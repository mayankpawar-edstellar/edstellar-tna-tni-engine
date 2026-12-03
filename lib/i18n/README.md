# App translation (i18n)

The app UI is available in 9 languages: en, de, fr, es, it, nl, pt (Brazil), ar (right-to-left), ja.
English is the source language. **The English text itself is the translation key**, so every
string stays written in English in the code. `lib/i18n/messages/<code>.json` maps English → translation;
anything missing falls back to English.

- Language choice: cookie `tna_lang` (switcher in the top bar, sign-in and profile pages), else the
  browser's Accept-Language, else English. Root layout sets `<html lang dir>`.
- `node scripts/i18n-extract.mjs` lists every string (`lib/i18n/strings.en.json`);
  `--check` reports translation coverage per language.

## How to make a string translatable

| Where | How |
|---|---|
| Client component (`"use client"`) | `import { useT } from "@/components/i18n/I18nProvider";` then `const t = useT();` inside the component and `{t("Save changes")}` |
| Server component | `import { getT } from "@/lib/i18n/server";` then `const t = await getT();` (make the component `async` if it isn't) |
| Route handler (`app/api/**/route.ts`) | `const t = await getT();` then `NextResponse.json({ error: t("Survey is closed.") }, …)` |
| Label kept in a constant, array, object or module-level data | wrap the literal with `tx("Label")` (`import { tx } from "@/lib/i18n/config"`) and translate where it is shown: `{t(item.label)}` |
| Dates/numbers shown to the user | client: `const tag = useIntlTag();` server: `await getIntlTag()`; use `toLocaleDateString(tag, …)` instead of a hard-coded `"en-GB"` |

## Rules

1. Wrap **every user-visible English string**: JSX text, `placeholder`, `title`, `aria-label`, `alt`,
   button and tab labels, option labels, table headers, empty states, toasts, error/success messages,
   `confirm()`/`alert()` text, headings and help text.
2. `t()` takes a **string literal**. Variable parts go in `{placeholders}`:
   `t("Step {n} of {total}", { n, total })`. Never `t(\`Step ${n}\`)` and never build a sentence by
   joining several `t()` pieces — translate the whole sentence with placeholders so word order can change.
   Inline markup inside a sentence (`<b>`, links): split into whole phrases only when unavoidable, and keep
   each piece a meaningful phrase.
3. Plurals: separate strings, e.g. `n === 1 ? t("1 employee") : t("{n} employees", { n })`.
4. Keep the English **exactly as it is** (it is both the key and the English UI). Don't reword, re-punctuate or fix typos.
5. **Do not translate**: data from the database or files (people, departments, skills, roles, organisation
   names, framework items), ids, slugs, URLs, CSS classes, enum/status values used in code, strings compared in
   logic (`=== "Done"`), API field names, `console.*` text, text written to the database (Activity Log `action`
   text, stored audit reasons), CSV/xlsx column keys that other code reads, AI prompts sent to the model.
   If a status value is shown to users, translate at display: `{t(status)}` with the label marked `tx()` at its definition.
6. Brand and product names stay as they are: Edstellar, TNA/TNI Engine, TNA, TNI, IDP, HRIS, LMS, AI modes' proper names may be translated.
7. Don't change behaviour, markup structure or styling. Only wrap strings and add the `t`/`tx` imports.
8. After editing run `npx tsc --noEmit -p . 2>&1 | grep -v "^documents/" | grep error` — it must print nothing for your files.
