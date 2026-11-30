  def stop: ["the","and","for","with","from","into","when","that","this","add","fix","make","use","should","not","are","can","new"];
  def toks: ascii_downcase | [scan("[a-z0-9]+")] | map(select(length > 2)) | . - stop | unique;
  def sim($a; $b): ($a | toks) as $x | ($b | toks) as $y
    | if ($x | length) == 0 or ($y | length) == 0 then 0
      else ((($x - ($x - $y)) | length) / (($x + $y) | unique | length) * 100 | floor) / 100 end;
  # GitHub closing keywords only: a PR that merely mentions #N is not delivering it.
  def closes($n): (.body // "") | test("(?i)\\b(close[sd]?|fix(e[sd])?|resolve[sd]?)[ :]+#" + ($n | tostring) + "\\b");
  def closed_refs: [ (.body // "") | scan("(?i)\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)[ :]+#([0-9]+)")[0] | tonumber ] | unique;
  def fps: [ (.body // "") | scan("(?m)^[ \t]*fingerprint:[ \t]*([^\n]*[^ \t\n])")[0] ];
  def paths: [ (.body // "") | scan("[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)+\\.[A-Za-z0-9]+") ] | unique;
  # The AC section: lines after the LAST "## Acceptance Criteria" heading, up to the next "## ".
  def has_acs: ((.body // "") / "\n") as $l
    | [ $l | to_entries[] | select(.value | test("^##[ \t]+Acceptance Criteria")) | .key ] as $h
    | if ($h | length) == 0 then false
      else [ $l[($h | last) + 1:][] ] as $t
        | ([ $t | to_entries[] | select(.value | test("^##[ \t]")) | .key ] | first) as $e
        | (if $e == null then $t else $t[:$e] end) | any(.[]; test("^[ \t]*[-*][ \t]+\\S")) end;

  [ $targets[] | . as $i | $i.number as $n
    | ($i | fps) as $myfp
    | (if $files == "" then ($i | paths) else ($files / ",") end) as $mine
    # Own branch = this card coming back (rebuild, rebase); never its own duplicate.
    | [ $open[] | select((.headRefName // "") | startswith("issue-\($n)-") | not) ] as $others

    | ( [ $merged[] | select(closes($n)) | "PR #\(.number) merged and closes #\($n)" ]
      + [ $merged[] | select(($myfp | length) > 0 and (fps - (fps - $myfp) | length) > 0)
          | "PR #\(.number) merged with the same fingerprint" ]
      + [ $merged[] | select(sim(.title; $i.title) >= $th) | "PR #\(.number) merged: \"\(.title)\"" ]
      + [ $closed[] | select(.number != $n and .stateReason != "NOT_PLANNED")
          | select(sim(.title; $i.title) >= $th or (($myfp | length) > 0 and (fps - (fps - $myfp) | length) > 0))
          | "issue #\(.number) closed: \"\(.title)\"" ] ) as $done

    | ( [ $others[] | select(closes($n)) | "open PR #\(.number) (\(.headRefName)) already closes #\($n)" ]
      + [ $others[] | select(closes($n) | not) | select(sim(.title; $i.title) >= $th)
          | "open PR #\(.number) covers it: \"\(.title)\"" ]
      + [ $cards[] | select(.number != $n)
          | select(((.status as $s | ["Building","QA","Review"] | index($s)) != null)
                   or (.status == "Ready" and .number < $n))
          | select(sim(.title; $i.title) >= $th)
          | "card #\(.number) in \(.status) covers it: \"\(.title)\"" ] ) as $busy

    | [ $others[] | select(closes($n) | not) | select(sim(.title; $i.title) < $th)
        | . as $p | [ ($p.files // [])[] | .path ] as $pf
        | ($mine - ($mine - $pf)) as $hit
        | select(($hit | length) > 0)
        | { pr: $p.number, issues: ($p | closed_refs), files: $hit } ] as $overlap

    | ( [ $merged[] | { ref: "#\(.number)", kind: "merged-pr", title, sim: sim(.title; $i.title) } ]
        + [ $others[] | { ref: "#\(.number)", kind: "open-pr", title, sim: sim(.title; $i.title) } ]
        + [ $closed[] | select(.number != $n) | { ref: "#\(.number)", kind: "closed-issue", title, sim: sim(.title; $i.title) } ]
        + [ $cards[] | select(.number != $n) | { ref: "#\(.number)", kind: "card:\(.status)", title, sim: sim(.title; $i.title) } ]
        | map(select(.sim >= 0.25 and .sim < $th)) | sort_by(-.sim) | .[:5] ) as $near

    | { number: $n, title: $i.title, candidates: $near, blockedBy: [], conflictWith: [], _files: $mine }
      + ( if ($done | length) > 0 then
            { verdict: "hold", tag: "done", reason: "already delivered", evidence: $done }
          elif ($busy | length) > 0 then
            { verdict: "hold", tag: "in-progress", reason: "already being built elsewhere", evidence: $busy }
          elif ($i | has_acs | not) then
            { verdict: "hold", tag: "unclear", reason: "no `## Acceptance Criteria` bullets", evidence: ["issue #\($n) body"] }
          elif ($overlap | length) > 0 then
            { verdict: "sequence", tag: "overlap",
              reason: "open PRs touch the same files — build after them",
              evidence: [ $overlap[] | "open PR #\(.pr) touches \(.files | join(", "))" ],
              blockedBy: ([ $overlap[].issues[] ] | unique - [$n]),
              conflictWith: [ $overlap[].pr ] }
          else
            { verdict: "proceed", tag: "clean", reason: "no duplicate, no overlap", evidence: [] }
          end ) ]
  # Peer overlap: two cards checked together name the same files and neither has an open
  # PR yet. The lower-numbered one goes first; the other waits behind it. Sequencing both
  # against each other parks both forever (#180/#181 on 2026-10-03, corpus.ts).
  | sort_by(.number)
  | reduce .[] as $c ({out: [], go: []};
      ([ .go[] | select((.files - (.files - $c._files)) | length > 0) ] | first) as $first
      | if $c.verdict == "proceed" and $first != null then
          .out += [ $c + { verdict: "sequence", tag: "overlap",
                           reason: "a lower-numbered card in this check touches the same files — build after it",
                           evidence: [ "#\($first.number) touches \(($first.files - ($first.files - $c._files)) | join(", "))" ],
                           blockedBy: [ $first.number ] } ]
        elif $c.verdict == "proceed" then
          .out += [ $c ] | .go += [ { number: $c.number, files: $c._files } ]
        else .out += [ $c ] end)
  | .out | map(del(._files))
  | INDEX(.number | tostring)
