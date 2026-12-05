# Chinese pages

English HTML is the source of truth. `build_zh.py` writes `<page>.zh.html` next to each English page, so relative asset paths and scripts keep working.

```sh
python3 i18n/build_zh.py            # rebuild every .zh.html, print what is untranslated
python3 i18n/build_zh.py --missing  # also write i18n/missing.tsv (id, page, English)
python3 i18n/build_zh.py --merge new.tsv   # fold id<TAB>Chinese lines into zh.json
```

Each translatable segment (a block's inner HTML, a stray text node, or an `alt`/`aria-label`/`title`/`placeholder`/meta description) is keyed by the first 10 hex digits of the SHA-1 of its whitespace-normalized English. A segment with no entry stays in English, so an English edit never breaks the Chinese page; it only shows up in the missing list. After editing an English page: run `--missing`, translate the new lines, `--merge` them, rebuild, then bump the `?v=` hashes.

Links between site pages are pointed at the `.zh.html` versions. The language switch (`.lang-switch`) and the `hreflang` alternates keep their English targets. Text that page scripts write at run time stays English.

## Keep both languages in step

Every change to an English page goes out with its Chinese page in the same commit. `python3 i18n/check_sync.py` rebuilds the Chinese pages and fails if any English text is untranslated or a rebuilt `.zh.html` is not staged. Install it once per clone as the pre-commit hook:

```sh
python3 i18n/check_sync.py --install
```

Text that should stay as it is in Chinese (file names, register addresses, pin names) goes into `zh.json` with the English text as its translation, so it no longer counts as missing.

## Site search

`search/build_index.py` builds `search/index.en.json` and `search/index.zh.json` from the pages (one entry per heading). `check_sync.py` rebuilds them, so stage the two files with any page change. The search box itself is in `navigation.js`.
