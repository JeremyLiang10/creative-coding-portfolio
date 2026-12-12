# Spatial Orchestra V2

A Three.js and Web Audio music sandbox, developed from Study 01. The instruments are the Sphere (melody), Cube (percussion), Crystal (harmony), triangular prism (bass), Guitar (recorded steel-string acoustic guitar), and Guzheng (recorded plucked strings).

## Run locally

In the project directory, run `python3 serve.py` and open [Spatial Orchestra](http://127.0.0.1:8766/). The local server prevents Chrome from mixing cached modules with newly edited ones. Click **Enable sound** to unlock audio. The pinned Three.js r160.1 module and its MIT license are included in `vendor/`, so the server can run offline.

## Play

- The project opens in **Performance → Arrange**. Click **Enable sound** or **Play sequencer** to start the loop. The bright end of the highlight on the record's rim marks the current position. Moving an instrument around the record changes its step in the 16-step loop.
- Adjust the overall volume with the top slider or turn the physical knob clockwise to increase volume and counterclockwise to decrease it. Scroll over the knob for small adjustments. Both controls stay in sync.
- The record keeps turning with the needle raised. Click the tonearm to lower the needle and begin the loop from the next beat the highlight reaches. Click again to lift it and stop the sound. The tonearm and the playback button control the same loop.
- Drag with the mouse or pinch with your hand to place an instrument freely. Near a colored beat line, the line highlights and the instrument snaps onto it on release. Its height and distance from the center stay the same. Hide **Guides** to turn off snapping.
- Select an instrument in **Performance → Arrange** to read what it plays. **Hear this sound** pauses the sequencer and plays one note from that instrument. Select **Play sequencer** to listen to the arrangement again.
- **Ambient** shares a sixteenth-note clock across all instruments. Height quantizes pitch to C-major pentatonic notes, size sets volume, rotation changes the filter, and faster movement adds modulation.
- Bring two different instruments close to reveal their shared outline. Select one to see the combination’s name and its timing relationship. In the sequencer, two notes on the same step fuse as they play together. One or two steps apart, the earlier note sends a wave and the later note answers with a softer fusion voice. Farther apart in time, each keeps its own sound. This works across the end of the loop. The effect fades with spatial distance.
- In **Arrange**, pause the sequencer to place instruments in silence. **Touch** plays on click. **Pluck** plays when an unpressed cursor crosses an instrument quickly. The speed controls intensity and the object springs back after the hit.
- **Space** toggles the sequencer in Performance when focus is outside the controls.
- Point at an instrument to see its edges change color. A selection in Arrange remains highlighted while you move the pointer away.
- Drag in Arrange to move on the horizontal plane. **Shift + drag** changes height. Select an instrument to adjust its height, size, and rotation or remove it. **Delete** removes the selection and **Esc** returns to Arrange.
- Right-drag to orbit, scroll to zoom, or use **Top view**. **Guides** hides the orbital grid and **Reset** restores the starter arrangement.

## Source

`src/main.js` connects the modules. `scene.js` renders the stage and camera, `sound-objects.js` owns each instrument and its animation, and `spatial.js` computes connections and musical mappings. `audio-engine.js` synthesizes audio, `sequencer.js` schedules notes with the Web Audio clock, `interaction.js` handles the pointer, and `ui.js` binds the interface.

Phases 1–3 cover the mouse prototype. Camera-based hand tracking is Phase 4.

## Instrument recordings

Guitar plays recorded steel-string notes. Fast plucks use the stronger recordings. The WAVs in `assets/guitar/` were converted from the CC0 [Meta Steel Guitar](https://github.com/facebookincubator/Meta-open-sound/tree/514c926efecdb3c7812bf00eedf8e5c8d61dd681/systems/instruments/meta-steel-guitar) Ogg samples, mixed to mono, trimmed and level-adjusted. The Guzheng samples in `assets/guzheng/` use CC0 single-note edits from [XSXB-Band-Samples](https://github.com/sparklecatta-lang/XSXB-Band-Samples/tree/4ce222ecff5f6f1e38470b1e8b22eb31b1a3a040/samples/guzheng), sourced from [Pufermufin’s guzheng recording](https://freesound.org/people/Pufermufin/sounds/396868/). Those samples were converted to mono WAVs, level-adjusted, and given short edge fades.

## Camera hand control

Place the front-facing camera near the top center of the display and click **Hand tracking**. The mirrored camera fills the background, with the 3D record player in front. Camera frames stay in the browser. Keep both hands visible and separated to check for **2 hands** before pinching. Click **Hand tracking** again to close the camera and return to the dark scene.

- Tap **First person** for a lower tabletop view with two tracked wireframe hands. Tap the same button again to return to the orbit view.
- Point with an open index finger. The mirrored light dot follows it. The closest instrument under the ray gets a mint outline, including an instrument at the back of the scene when its edge is visible. Right-drag or use **Top view** to reveal an instrument hidden behind another.
- In **Arrange**, use either hand to pinch over an instrument and grab it. Slide your hand to move it. With your palm at a similar angle, move your hand away from the webcam to pull the object toward you, or toward the webcam to send the object deeper. Depth is relative to each grab and moves along the floor.
- While holding an instrument, pinch with your second hand to move it with both hands. Spread or close your hands to resize it. Turn the line between your hands to rotate it. Release your second hand to return to single-hand depth control. Release your grabbing hand to place the instrument.
- To move the camera in **Arrange**, aim both index fingers at empty space and pinch with both hands. Move them together to orbit or tilt the view. Spread them to zoom in, or bring them together to zoom out. Open either hand to stop moving the camera.
- Click **Enable sound** once. Point at the tonearm or its round pivot until the tonearm hint appears. Pinch and lift your hand to raise the needle and pause, or pinch and lower your hand to set the needle down and play. Release the pinch before moving it again. The record keeps spinning when the needle is up.
- Hold up an index and middle finger in a V for half a second to toggle the same playback without aiming at the tonearm. Relax your fingers before doing it again. Both gestures control automatic playback in **Ambient** and the sequencer in **Performance**.
- In **Arrange**, start with both hands apart and clap in view of the camera to add a percussion hit and a ripple on the record. Separate your hands again before repeating. With audio muted the ripple still appears.
- In **Arrange**, hold thumbs up to add an instrument of the selected type, or the last type you added. The first addition defaults to a sphere. Select an instrument and hold thumbs down to delete it. Relax your fingers between gestures.
- In Performance **Touch**, pinch over an instrument to play it once. In **Pluck**, sweep across it with an open hand. A tracking gap releases any grab. The mouse stays available for view controls and as an alternative input.

The hand camera and landmark tracking run in `src/hand-camera.js` and `src/hand-gestures.js`. `src/hand-input.js` maps the fingertip to the same scene raycaster used by the mouse. Local MediaPipe runtime files and license are under `vendor/hands/`.
