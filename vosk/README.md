# Vosk voice engine (test)

Offline speech recognition in the browser, used when Settings › Voice engine is "Vosk".

- `vosk.wasm.js`, `vosk.worker.js`, `vosk.wasm`: from the npm package `@lichess-org/vosk-browser` 0.0.3
  (a maintained fork of vosk-browser by Ciaran O'Reilly), Apache License 2.0.
- `model-en.tar.gz`: `vosk-model-small-en-us-0.15` from Alpha Cephei (https://alphacephei.com/vosk/models),
  Apache License 2.0.

The worker keeps the unpacked model in IndexedDB, so it downloads once per phone.
