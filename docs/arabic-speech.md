# How Natta hears Arabic

The microphone is open all day. Everything up to the name happens on the computer:

1. Silero VAD finds speech. Silence is never decoded.
2. Moonshine Base Arabic (quantized, 142 MB, included in the installers) writes the sentence down.
3. `src/wake.mjs` looks for «نطة», alone or after «يا», in every way the recognizer tends to spell it. Without the name nothing happens.
4. `src/spoken.mjs` compares the sounds with the short list of things Natta can do by herself, including the programs
   installed on the computer. "يا نقة افتح يوتوب" still opens YouTube.
5. Anything longer is listened to again by a connected model that accepts sound (Google or OpenRouter), if the person left
   that switched on. Only the sentence after the name is sent. Without such a model the local transcript is used, and two
   stray words lead to «قول تاني؟» instead of a guess.

Shutting down, restarting and signing out need a clear match and count down ten seconds.

## Measured

Synthetic voices only (Supertonic 3, ten voices), no key connected, one thread of a cloud CPU.

| | Result |
| --- | --- |
| «يا نطة …» noticed | 66 of 70 clips |
| Reactions to other sentences | 0 of 48 clips |
| «افتحي الإعدادات بتاعتك» · «الساعة كام» | 10 of 10 · 10 of 10 |
| «افتحي جوجل» | 8 of 10, twice «قول تاني؟» |
| «اقفلي الجهاز» | 6 of 10, otherwise «قول تاني؟», never something else |
| «دوري على سعر الدهب النهارده» word for word | 5 of 10. Free text is what the connected model is for |
| Time for one sentence | 0.1 to 0.4 s |

Character error rate on 40 commands: Moonshine 6.6 %, a zipformer of 340 MB 17.6 %, Cohere Transcribe 2.1 % but 1.6 GB, which is why
version 1 needed a large download before anybody could speak.

## Limits

The clips are clean, computer-made and closer to Standard Arabic than people are. Real speakers, accents, distance and noise
will do worse. Nobody has measured Natta with human voices yet.
