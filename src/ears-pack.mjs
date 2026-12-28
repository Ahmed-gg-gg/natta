// The small Arabic recognizer that ships inside Natta, pinned by checksum.
export const EARS_ARCHIVE = Object.freeze({
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-moonshine-base-ar-quantized-2026-02-27.tar.bz2',
  sha256: '4d3f16fe354d8536d3323d3eaf4c12fafb1976b5dc0a12862ab25934da94285b',
  folder: 'sherpa-onnx-moonshine-base-ar-quantized-2026-02-27',
})
export const EARS_VAD = Object.freeze({
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
})
/** File name in `ears/`, its size in bytes and its SHA-256. */
export const EARS_FILES = Object.freeze({
  'encoder_model.ort': [31326824, '68e50ebe0317ce909f098044a5dda2a76e6b86dc882829a317771fbafc5826ae'],
  'decoder_model_merged.ort': [109424552, '8f272cb50818e28ad86bbffc21e1450a4d57155e95f099ca6a236f38f4d9eafb'],
  'tokens.txt': [549350, '2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049'],
  'silero_vad.onnx': [643854, '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'],
  LICENSE: [13344, '6148d7574a6554b7379b633cfd4c4fe5840c3f548d13bc83e00b52dc6fa00abd'],
})
