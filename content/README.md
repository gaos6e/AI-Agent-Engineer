# Content layout

Supplemental learning content is organized by content type first and language second:

```text
content/
├─ example-resources/
│  ├─ zh-CN/
│  └─ en/
├─ example-projects/
│  ├─ zh-CN/
│  └─ en/
└─ landmarks/
   ├─ zh-CN/
   └─ en/
```

- `example-resources/` contains the code, fixtures, data, and supporting notes used by formal courses.
- `example-projects/` contains independent source-learning projects such as nanobot.
- `landmarks/` contains the bilingual milestone-reading library.
- `docs-CN/` and `docs-EN/` contain formal course documents only.

The website staging layer maps these physical directories back to the existing public routes. Moving content here does not change URLs such as `/zh-CN/examples/...`, `/en/examples/...`, or `/zh-CN/landmarks/...`.
