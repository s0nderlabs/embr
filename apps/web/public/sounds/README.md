# Sounds

Three short interface sounds, the same three clips OurSpaces uses (his ask, Dec 7: theirs are
"thocky", the synthesised ones were not). They come from Mixkit, downloaded from Mixkit and
trimmed here; nothing was copied from another project's files.

| File | Mixkit name | Mixkit id | Used for |
|---|---|---|---|
| `tap.mp3` | Typewriter soft click | 1125 | anything you press |
| `set.mp3` | Plastic bubble click | 1124 | a press that chooses a value |
| `done.mp3` | Explainer video pops whoosh light pop | 3005 | a lock signs |
| `boost.mp3` | Arcade retro run sound (its first rising sweep, 0.25 s) | 220 | the fast demo turns on |
| `slow.mp3` | the same sweep, played backwards | 220 | the fast demo turns off |

Licence: Mixkit Sound Effects Free License (https://mixkit.co/license/#sfxFree), read Dec 7 2026:
free for commercial and non-commercial projects, as part of a larger product; not to be
redistributed on their own or as stock.

How they were made (source: `https://assets.mixkit.co/active_storage/sfx/{id}/{id}-preview.mp3`):

```bash
ffmpeg -i src-1125.mp3 -af "atrim=start=0.097:duration=0.11,asetpts=PTS-STARTPTS,volume=-2.12dB,afade=t=out:st=0.07:d=0.04" -ac 1 -ar 44100 -b:a 96k tap.mp3
ffmpeg -i src-1124.mp3 -af "atrim=start=0.1:duration=0.1,asetpts=PTS-STARTPTS,volume=-7.06dB,afade=t=out:st=0.06:d=0.04" -ac 1 -ar 44100 -b:a 96k set.mp3
ffmpeg -i src-3005.mp3 -af "atrim=start=0.0:duration=0.18,asetpts=PTS-STARTPTS,volume=-5.38dB,afade=t=out:st=0.14:d=0.04" -ac 1 -ar 44100 -b:a 96k done.mp3
```

The two demo sounds (added Dec 7 on his ask for "another fx sound" for the fast demo):

```bash
ffmpeg -i src-220.mp3 -af "atrim=start=0.09:duration=0.25,asetpts=PTS-STARTPTS,volume=<gain>dB,afade=t=in:st=0:d=0.008,afade=t=out:st=0.21:d=0.04" -ac 1 -ar 44100 -b:a 96k boost.mp3
ffmpeg -i src-220.mp3 -af "atrim=start=0.09:duration=0.25,asetpts=PTS-STARTPTS,areverse,volume=<gain>dB,afade=t=in:st=0:d=0.008,afade=t=out:st=0.21:d=0.04" -ac 1 -ar 44100 -b:a 96k slow.mp3
```

The gain was set so each peaks at about -4.8 dB, like the others.
