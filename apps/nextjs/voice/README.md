# Local question voice

The Node worker runs [Kokoro-82M v1.0](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) with CPU inference. Question text stays on the application server. No model downloads or third-party speech requests are made during play.

The [Apache 2.0 license](./LICENSE) applies to the following data from the model release at revision `1939ad2a8e416c0acfeecc08a694d14ef25f2231`.

- `af_heart.bin` is the unchanged American English voice from `voices/af_heart.bin`.
- `vocab.json` contains the `model.vocab` mapping extracted from `tokenizer.json`.
- `kokoro-q8-shards` supplies the quantized ONNX model through the package lock. Its six parts concatenate to the original `model_quantized.onnx` with SHA-256 `fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478`.

The [phonemizer](https://github.com/xenova/phonemizer.js) package supplies English phonemes using eSpeak NG. [ONNX Runtime](https://github.com/microsoft/onnxruntime) executes the model.
