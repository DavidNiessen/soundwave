# Third-party parts and their licences

Soundwave itself is under the [Apache License 2.0](../LICENSE); see also [NOTICE](../NOTICE). Third-party parts keep their own licences:

| Part                                                                                                                              | Licence                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| three.js, React, fft.js, music-metadata, ONNX Runtime Web                                                                         | MIT                                                                              |
| idb, lucide-react                                                                                                                 | ISC                                                                              |
| mediabunny (the replay videos' MP4 writer)                                                                                        | MPL 2.0                                                                          |
| Basic Pitch (code and model), Tauri                                                                                               | Apache-2.0 (Tauri also MIT)                                                      |
| Bai Jamjuree typeface (`packages/brand/fonts/bai-jamjuree`)                                                                       | SIL Open Font License 1.1                                                        |
| Crowd characters and their dance loop: Ultimate Modular Men, Ultimate Modular Women and Universal Animation Library by Quaternius | CC0 1.0 (public domain)                                                          |
| Controller button symbols (`apps/web/src/input/padArt.ts`): Input Prompts by Kenney (kenney.nl)                                   | CC0 1.0 (public domain)                                                          |
| The crowd in the finale sound: "Crowd cheering" by voicebosch, from Pixabay                                                       | Pixabay Content License (free to use, not to be passed on as a standalone sound) |
| The applause under it: recordings by thore (public domain) and by Sandermotions (CC0), from Wikimedia Commons                     | Public domain / CC0 1.0                                                          |
| Demucs (the code the stem model was exported from)                                                                                | MIT                                                                              |
| Beat This (code and model)                                                                                                        | MIT                                                                              |
| SwiftF0 (the singing pitch model)                                                                                                 | MIT                                                                              |

The Demucs stem model (`models/htdemucs/`, and the copy the game downloads) is the published `htdemucs` weights in another file format. Its authors released the code under the MIT licence but state that the licence of the weights is not clear, because part of the music they were trained on was only cleared for research; the Apache licence of this repository does not cover them. Songs you import stay on your machine.

The beat model (`apps/web/public/models/beat-this/`) is Beat This's published `small0` weights in another file format. Its authors released code and weights under the MIT licence, and note that some of the recordings it was trained on are copyrighted or under limited Creative Commons licences.
