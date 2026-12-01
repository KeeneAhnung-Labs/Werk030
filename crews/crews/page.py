"""Fetch one public page and extract the on-page facts the SEO crew reports on."""
import http.client
import ipaddress
import socket
import urllib.request
from html.parser import HTMLParser
from urllib.parse import urlsplit

MAX_BYTES = 2_000_000
MAX_TEXT = 6_000
TIMEOUT_S = 15  # shortcut: per socket read, not total; add a deadline if a slow site stalls runs


def _is_public(ip: str) -> bool:
    address = ipaddress.ip_address(ip)
    return address.is_global and not address.is_multicast


def _connect_public(address, *args, **kwargs):
    """socket.create_connection that refuses private, loopback and link-local targets."""
    host, port = address
    ips = [info[4][0] for info in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]
    if not ips or not all(_is_public(ip) for ip in ips):
        raise ValueError(f"{host} does not resolve to a public address")
    # Connect to a checked IP, not the name, so a second DNS answer can't swap the target.
    for ip in ips[:-1]:
        try:
            return socket.create_connection((ip, port), *args, **kwargs)
        except OSError:
            continue
    return socket.create_connection((ips[-1], port), *args, **kwargs)


class _HTTPConnection(http.client.HTTPConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _connect_public


class _HTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = _connect_public


class _HTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_HTTPConnection, req)


class _HTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_HTTPSConnection, req)


def _opener() -> urllib.request.OpenerDirector:
    # Built by hand: no proxy, file: or ftp: handlers, so every hop goes through _connect_public.
    opener = urllib.request.OpenerDirector()
    for handler in (
        _HTTPHandler,
        _HTTPSHandler,
        urllib.request.HTTPRedirectHandler,
        urllib.request.HTTPDefaultErrorHandler,
        urllib.request.HTTPErrorProcessor,
        urllib.request.UnknownHandler,
    ):
        opener.add_handler(handler())
    return opener


class _Facts(HTMLParser):
    _HIDDEN = frozenset({"script", "style", "noscript", "template", "svg"})

    def __init__(self):
        super().__init__()
        self.facts = {
            "lang": None, "title": None, "meta_description": None, "meta_robots": None,
            "canonical": None, "h1": [], "h2": [], "images": 0, "images_without_alt": 0,
        }
        self.text: list[str] = []
        self._hidden = 0
        self._capture: str | None = None
        self._buffer: list[str] = []

    def handle_starttag(self, tag, attrs):
        attr = {name: value or "" for name, value in attrs}
        if tag in self._HIDDEN:
            self._hidden += 1
        elif self._hidden:
            return
        elif tag == "br":
            self._buffer.append(" ")
        elif tag in ("title", "h1", "h2"):
            self._capture, self._buffer = tag, []
        elif tag == "html":
            self.facts["lang"] = attr.get("lang")
        elif tag == "meta" and attr.get("name", "").lower() in ("description", "robots"):
            self.facts[f"meta_{attr['name'].lower()}"] = attr.get("content", "")[:500]
        elif tag == "link" and "canonical" in attr.get("rel", "").lower().split():
            self.facts["canonical"] = attr.get("href")
        elif tag == "img":
            self.facts["images"] += 1
            self.facts["images_without_alt"] += "alt" not in attr  # alt="" is valid: decorative

    def handle_endtag(self, tag):
        if tag in self._HIDDEN:
            self._hidden = max(0, self._hidden - 1)
        elif tag == self._capture:
            value = " ".join("".join(self._buffer).split())[:300]
            if tag == "title":
                self.facts["title"] = self.facts["title"] or value
            elif len(self.facts[tag]) < 20:
                self.facts[tag].append(value)
            self._capture = None

    def handle_data(self, data):
        if self._hidden:
            return
        if self._capture:
            self._buffer.append(data)
        if self._capture != "title":
            self.text.append(data)


def extract(html: str) -> dict:
    parser = _Facts()
    parser.feed(html)
    parser.close()
    return {**parser.facts, "text": " ".join(" ".join(parser.text).split())[:MAX_TEXT]}


def fetch_page(url: str) -> dict:
    """Return the facts of one HTML page. Raises if it can't be read safely."""
    if urlsplit(url).scheme not in ("http", "https"):
        raise ValueError("site_url must be an http or https URL")
    request = urllib.request.Request(url, headers={"User-Agent": "seo-check/1.0"})
    with _opener().open(request, timeout=TIMEOUT_S) as response:
        content_type = response.headers.get_content_type()
        if content_type not in ("text/html", "application/xhtml+xml"):
            raise ValueError(f"site_url returned {content_type}, not HTML")
        body = response.read(MAX_BYTES + 1)
        # shortcut: charset from the header only, else UTF-8
        charset = response.headers.get_content_charset() or "utf-8"
        return {
            "final_url": response.geturl(),
            "x_robots_tag": response.headers.get("X-Robots-Tag"),
            "truncated": len(body) > MAX_BYTES,
            **extract(body[:MAX_BYTES].decode(charset, errors="replace")),
        }
