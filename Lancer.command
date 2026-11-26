#!/bin/bash
cd "$(dirname "$0")"
lsof -ti tcp:8793 >/dev/null 2>&1 || (python3 -m http.server 8793 --bind 127.0.0.1 >/dev/null 2>&1 &)
sleep 1
open -a Safari http://127.0.0.1:8793/index.html
