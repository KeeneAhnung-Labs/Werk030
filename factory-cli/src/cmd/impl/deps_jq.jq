  # Everything after the LAST "## Blocked by" heading, stopping at the next
  # "## " heading so a following section is never swallowed.
  def section:
    ( . / "\n" ) as $lines
    | [ $lines | to_entries[] | select(.value | test("^##[ \t]+Blocked by[ \t]*$")) | .key ] as $heads
    | if ($heads | length) == 0 then null
      else ( $heads | last ) as $at
        # Take the lines after the heading, then cut at the first line that is
        # itself a heading. Done by index rather than by substituting a sentinel
        # string: a sentinel has to be a value no real line can equal, and the
        # obvious choices are control characters — which is how a NUL byte ended
        # up in this script and made git treat it as a binary file.
        | [ $lines[($at + 1):][] ] as $tail
        | ( [ $tail | to_entries[] | select(.value | test("^##[ \t]")) | .key ] | first ) as $end
        | if $end == null then $tail else $tail[:$end] end
      end;

  # Issue numbers on a bullet: "- #32 — The price feed" -> 32
  def refs: [ .[] | select(test("^[ \t]*-[ \t]*#[0-9]+"))
                  | capture("^[ \t]*-[ \t]*#(?<n>[0-9]+)").n | tonumber ];

  # A BULLET that claims None while naming an issue is the landmine of 2026-08-20.
  # Restricted to bullets on purpose: a blockquote underneath may legitimately
  # explain why a past blocker no longer applies, and naming it there is history,
  # not a dependency. Only the bullet is the machine-read line.
  def none_but_names: any(.[];
        (test("^[ \t]*-[ \t]*[Nn]one")) and (test("#[0-9]+")));

  def blank: (map(select(test("[^ \t]"))) | length) == 0;

  # The lanes write `blocked-by: 32, 91` as the last line of a Block comment. The
  # most recent one wins over the issue body: a lane that just parked the card
  # knows why, and the `## Blocked by` in the body may be weeks older.
  #
  # `blocked-by: -` is NOT "no blockers". It means nothing on this board clears
  # it — a credentials, permissions or product-decision block — so the card is
  # parseable AND deliberately not runnable. Only a person moves it.
  def comment_line:
    [ (.comments.nodes // .comments // [])[]
      | (.body // "") | split("\n")[]
      | select(test("^[ \t]*blocked-by:"; "i")) ]
    | last // null;

  def bodies: [ (.comments.nodes // .comments // [])[] | (.body // "") ];
  def label_names: [ (.labels.nodes // .labels // [])[] | (.name // "") ];
  # Index of the newest 🙋 Block comment, or null.
  def needs_at: ( bodies | to_entries
                  | map(select(.value | test("Reason tag:[^\n]*🙋"))) | last | .key ) // null;
  def needs_you: (label_names | index("needs-you") != null) or (needs_at != null);


  ( [ .[] | .number ] ) as $open
  | ( if $only == "" then null else ($only / "," | map(tonumber)) end ) as $filter
  | [ .[]
      | . as $i
      | ($i.body | section) as $sec
      | ($i | comment_line) as $cl
      | ( if $cl != null then
            ( $cl | capture("blocked-by:[ \t]*(?<v>.*)$"; "i").v | gsub("[ \t]"; "") ) as $v
            | if $v == "-" or $v == "" then
                { parseable: true, blockers: [], human_gated: true, why: "" }
              elif ($v | test("^[0-9]+(,[0-9]+)*$")) then
                { parseable: true, blockers: ($v / "," | map(tonumber)), human_gated: false, why: "" }
              else
                { parseable: false, blockers: [], human_gated: false,
                  why: ("the `blocked-by:` line reads \"" + $v + "\" — it must be issue numbers alone, or `-`") }
              end
          elif $sec == null then
            { parseable: false, blockers: [], human_gated: false,
              why: "no `## Blocked by` section — silence is not the same as None" }
          elif ($sec | blank) then
            { parseable: false, blockers: [], human_gated: false,
              why: "`## Blocked by` section is empty — write `- None.` if nothing blocks it" }
          elif ($sec | none_but_names) then
            { parseable: false, blockers: ($sec | refs), human_gated: false,
              why: "the section says None and then names an issue — a planner reads no blocker, a human reads one" }
          elif (($sec | refs) | length) > 0 then
            { parseable: true, blockers: ($sec | refs), human_gated: false, why: "" }
          elif ($sec | any(.[]; test("^[ \t]*-?[ \t]*[Nn]one"))) then
            { parseable: true, blockers: [], human_gated: false, why: "" }
          else
            { parseable: false, blockers: [], human_gated: false,
              why: "`## Blocked by` section has no `- #N` bullets and no `- None.`" }
          end ) as $p
      | ( [ $p.blockers[] | select(. as $b | $open | index($b)) ] ) as $stillOpen
      | { number: $i.number, title: $i.title, state: $i.state,
          blockers: $p.blockers, openBlockers: $stillOpen,
          parseable: $p.parseable,
          humanGated: $p.human_gated,
          runnable: ($p.parseable and ($p.human_gated | not) and (($stillOpen | length) == 0)),
          why: $p.why,
          needsYou: ($i | needs_you),
          needsYouDone: false }
    ]
  | ( if $filter == null then . else map(select(.number as $n | $filter | index($n))) end )
  | INDEX(.number | tostring)
