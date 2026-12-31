# HuntDesk plugin packs

A plugin is a small local checker. HuntDesk ships two examples in this folder. There is no marketplace yet; copy a pack into `plugins/` or paste the JSON into the Plugins box in the app.

## JSON format

```json
{
  "id": "my-check",
  "name": "Short name",
  "version": 1,
  "description": "What this checker looks for.",
  "match": {
    "urlPattern": "/admin",
    "evidencePattern": "optional-regex",
    "bugTypes": ["misconfig"]
  },
  "advice": "What the hunter should do next, inside scope."
}
```

- `urlPattern` is matched against finding assets and evidence titles.
- `evidencePattern` is matched against stored request and response text.
- `bugTypes` is optional. If present, a finding of that type also matches.

Keep checkers passive. A plugin may read the current hunt session. It must not scan hosts, and it must not send keys anywhere.

## Markdown skill packs

A markdown pack is a note the hunter can read:

```md
# JWT check
Look for `eyJ` tokens in responses. Confirm scope before you write a finding.
```

HuntDesk shows the markdown as advice. It does not execute markdown.
