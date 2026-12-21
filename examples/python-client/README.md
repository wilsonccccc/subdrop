# Python Client Example

Read `~/.subdrop/token` and pass `X-Subdrop-Token` to `http://127.0.0.1:8830/api/projects`.

```python
import os, urllib.request, json
token = open(os.path.expanduser("~/.subdrop/token")).read().strip()
req = urllib.request.Request("http://127.0.0.1:8830/api/projects", headers={"X-Subdrop-Token": token})
print(json.loads(urllib.request.urlopen(req).read()))
```
