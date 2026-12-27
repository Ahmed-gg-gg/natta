# Arabic speech recognition

Natta transcribes Arabic on the device. The default engine was chosen by measurement, not by reputation.

## Method

- 20 commands in Egyptian and Standard Arabic, such as «دوس على رقم خمسة وعشرين» and «عايزك تفتح الواتساب وتبعت لمحمد إني هتأخر ربع ساعة».
- Each command was spoken by two Supertonic 3 voices, 40 clips in total. Turbo and Qwen3-ASR ran on a subset.
- Character error rate (CER) after folding spelling variants (أ/ا, ة/ه, ى/ي).
- "Commands" counts clips whose transcript triggers the same instant action as the reference.

| Engine | Download | Clips | CER | Commands |
| --- | --- | --- | --- | --- |
| Cohere Transcribe 03-2026 (int8) | 1.6 GB | 40 | 2.1% | 17/22 |
| Qwen3-ASR 0.6B (int8) | 838 MB | 20 | 7.3% | 7/11 |
| Whisper large-v3-turbo (int8) | 538 MB | 14 | 7.9% | 7/8 |
| Omnilingual 300M CTC v2 (int8) | 279 MB | 40 | 9.9% | 8/22 |
| Whisper Base, upstream's multilingual pack | 198 MB | 40 | 24.2% | 6/22 |

Cohere took about 0.7 s per clip with two threads of a cloud CPU. Whisper turbo was slower than real time.
Because of these results Arabic never falls back to Whisper Base.

## Limits

The clips are synthetic, clean and close to Standard Arabic pronunciation. Real speakers, accents and noisy rooms
will do worse, and the engines may rank differently. The clip count is small, so read the gaps as large or small, not
as exact figures.

## A fix this uncovered

Cohere dropped the last word when a sentence ran up to the end of the clip: «ربع ساعة» became «ربع».
`CohereSpeech` adds 0.6 s of silence. On 20 clips the last word was right 17 times instead of 14.
