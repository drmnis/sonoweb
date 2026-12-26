# SonoWeb

**See sound as a moving network.** Add a birdsong, a voice, music or any other sound. SonoWeb turns it into a rotating 3D network that grows as the sound plays, and saves it as a video.

### [Open SonoWeb](https://drmnis.github.io/sonoweb/)

Free, with nothing to install. Your files never leave your computer.

![SonoWeb with the demo sound](assets/screenshot.png)

| Smooth network | Spheres |
|---|---|
| ![Smooth network style](assets/preview.png) | ![Spheres style](assets/spheres.png) |

## Features

- Reads WAV, MP3, M4A, OGG, FLAC, MP4, MOV and WEBM, or records from the microphone
- Saves MP4 video with sound, up to 4K and 60 frames per second, in wide, tall or square shape
- Shows the network alone, or side by side with the original video, a picture or the spectrogram
- Two styles, Smooth network and Spheres, with several color sets and backgrounds
- Optional sound wave, spectrogram, cepstrogram and chromagram
- Exports a PNG picture and a CSV table of the measured values
- Works offline: download `index.html` and open it

## Use

1. Add one or more sounds or videos.
2. Choose what to show, the shape and the quality.
3. Drag the network to turn it, scroll or pinch to zoom.
4. Press **Save video**, or **Save all** for every sound in the list.

Saving video needs a recent version of Chrome or Edge on a computer. Depending on the system, the sound in the video is AAC or Opus. The app tells you when a file needs Chrome, Edge or VLC to play.

## How to read the network

| You see | It means |
|---|---|
| One bubble | One short piece of sound, 0.03 to 0.16 s at the standard detail |
| Bubbles close together | Sounds that are alike |
| Size | Loudness |
| Color | Spectral spread, from a pure whistle to a wide buzz. Pitch, centroid, loudness or time can be chosen instead |
| Link | Joins a sound to the one before it and, in the Smooth network style, to similar earlier sounds |
| Numbers | Top: spread (kHz). Left: flatness (0 tone, 1 noise). Right: centroid (kHz) |

## Method

The sound is measured every 10 ms with a Hann window of 2048 samples at common sampling rates. The steady background is estimated for each frequency and removed when the sound is clearly louder than it. Sound above the noise limit is cut into short pieces where its timbre changes. Each piece is described by 14 cepstral coefficients, spectral centroid, spread, flatness, crest and dominant frequency. Principal component analysis reduces these to three axes. In the Smooth network style, crowded bubbles are then moved slightly apart; the CSV file keeps the original positions.

## Limits

- Positions are relative within one file, so two networks do not share the same axes.
- Loudness is relative to the file and is not a calibrated sound pressure level.
- The network shows similarity. It does not identify species, speakers or instruments.
- Up to the first 15 minutes of a file are read.

## Privacy

All work is done in your browser. The page has no tracking, and its security policy blocks network connections from its code.

## Build from source

```
npm install
npm run build
```

This writes `index.html` from the files in `src/`. To test a build, open the page with `#selftest` at the end of the address.

## Citation

Islam, M. N. (2026). *SonoWeb: see sound as a moving network* (version 1.0.0) [Computer software]. https://github.com/drmnis/sonoweb

## License

[MIT](LICENSE) © 2026 Md. Nahidul Islam. Bundled library: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
