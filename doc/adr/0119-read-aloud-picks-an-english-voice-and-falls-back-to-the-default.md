# 119. Read aloud picks an English voice and falls back to the default one

- **Status:** accepted, 2026-12-17
- **Supersedes:** the `en-US` rule in [0116](0116-an-item-is-read-aloud-by-the-browsers-voice-in-english.md)

## Context

On an Android tablet the reading bar turned to Resume at once and nothing
was spoken. The browser refused the first sentence with an error other than
`interrupted` or `canceled`, and the app dropped the error's code, so the
cause could not be read. Android names a voice's language `en_US`, where
other browsers say `en-US`.

## Decision

**A reading picks an English voice from the browser's list.** The device's
default voice comes first when it speaks English, then a US English voice,
then any English voice; `en_US` counts as `en-US`. A voice whose language is
`en-US` as written is left to the browser, which then takes its own US
voice instead of the first in the list. With no list yet only the language
is set. Sentences stay under 200 characters.

**A missing voice retries the sentence once in the device's default voice.**
For `language-unavailable`, `voice-unavailable` and `synthesis-failed` the
rest of that reading uses the default voice: English in another voice beats
silence.

**Any other failure pauses with the browser's reason.** The bar reads
`Paused · Voice failed: <code>`. Resume clears the reason and tries the
sentence again, in English first; Skip clears it too.

## Consequences

A device with no English voice reads English text in its own language's
voice. The bar shows a code the browser chose, in English, without
explanation.
