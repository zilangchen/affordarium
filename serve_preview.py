#!/usr/bin/env python3
"""Serve a generated R6 site on loopback with byte-range support for seeking in films."""

import argparse
import os
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re


def byte_range(header, size):
    """Resolve one inclusive HTTP byte range, including suffix and open-ended requests."""
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
    if match is None or not any(match.groups()) or size <= 0:
        raise ValueError("No satisfiable byte range")
    first, last = match.groups()
    if not first:
        length = int(last)
        if length == 0:
            raise ValueError("Zero suffix length")
        return max(0, size-length), size-1
    start = int(first)
    end = min(int(last), size-1) if last else size-1
    if start > end:
        raise ValueError("Requested bytes are outside the file")
    return start, end


class PreviewServer(ThreadingHTTPServer):
    # Several pages can request films, models and images concurrently.
    request_queue_size = 128


class PreviewHandler(SimpleHTTPRequestHandler):
    remaining = None

    def send_head(self):
        self.remaining = None
        path = Path(self.translate_path(self.path))
        request = self.headers.get("Range")
        if not request or not path.is_file() or self.headers.get("If-Range"):
            return super().send_head()
        try:
            stream = path.open("rb")
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return None
        stat = os.fstat(stream.fileno())
        try:
            start, end = byte_range(request, stat.st_size)
        except ValueError:
            stream.close()
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self.send_header("Content-Range", f"bytes */{stat.st_size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        stream.seek(start)
        self.remaining = end-start+1
        self.send_response(HTTPStatus.PARTIAL_CONTENT)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Last-Modified", self.date_time_string(stat.st_mtime))
        self.send_header("Content-Range", f"bytes {start}-{end}/{stat.st_size}")
        self.send_header("Content-Length", str(self.remaining))
        self.end_headers()
        return stream

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        # A preview must show the file as it is now: without this a browser guesses how long
        # its saved copy stays fresh and shows the page from before the last update.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def copyfile(self, source, outputfile):
        try:
            if self.remaining is None:
                return super().copyfile(source, outputfile)
            remaining = self.remaining
            while remaining:
                block = source.read(min(remaining, 256*1024))
                if not block:
                    break
                outputfile.write(block)
                remaining -= len(block)
        except (BrokenPipeError, ConnectionResetError):
            # Browsers cancel in-flight ranges when the viewer seeks to a new time.
            return


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="assembled website directory")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on; 0.0.0.0 lets a phone on the same network open the preview")
    args = parser.parse_args()
    if not (args.directory / "index.html").is_file():
        parser.error("the assembled website must contain index.html")
    handler = partial(PreviewHandler, directory=str(args.directory.resolve()))
    with PreviewServer((args.host, args.port), handler) as server:
        print(f"http://{args.host}:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
