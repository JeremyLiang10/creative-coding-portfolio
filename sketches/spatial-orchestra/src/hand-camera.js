export class HandCamera {
  session = null;

  get active() { return this.session !== null; }

  get video() { return this.session?.video; }

  async start(onResults, onError, onInteractionError = console.warn) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Open Spatial Orchestra on localhost or HTTPS to use the camera.');
    if (!window.Hands) throw new Error('The hand tracking library could not load.');
    const session = { video: document.createElement('video'), ticket: 0, inFlight: null };
    this.session = session;
    session.video.muted = true;
    session.video.playsInline = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, aspectRatio: { ideal: 16 / 9 } },
        audio: false,
      });
      if (this.session !== session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      session.stream = stream;
      session.video.srcObject = stream;
      await session.video.play();
      if (this.session !== session) return;
      session.model = new window.Hands({
        locateFile: file => new URL(`../vendor/hands/${file}`, import.meta.url).href,
      });
      session.model.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: .50, minTrackingConfidence: .50 });
      session.model.onResults(result => {
        if (this.session !== session) return;
        try {
          onResults(result, performance.now());
        } catch (error) {
          // An interaction failure does not invalidate the camera stream or tracker.
          onInteractionError(error);
        }
      });

      // Only one inference at a time. Reuse camera frames just for rendering.
      let previousVideoTime = -1;
      let nextInference = 0;
      const frame = now => {
        if (this.session !== session) return;
        session.ticket = requestAnimationFrame(frame);
        if (session.inFlight || now < nextInference || session.video.readyState < 2) return;
        if (session.video.currentTime === previousVideoTime) return;
        previousVideoTime = session.video.currentTime;
        nextInference = now + 40;
        session.inFlight = session.model.send({ image: session.video }).then(
          () => { session.inFlight = null; },
          error => {
            session.inFlight = null;
            if (this.session === session) {
              this.stop();
              onError(error);
            }
          },
        );
      };
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (this.session !== session) return;
          this.stop();
          onError(new Error('The camera disconnected.'));
        });
      }
      session.ticket = requestAnimationFrame(frame);
    } catch (error) {
      if (this.session === session) this.stop();
      throw error;
    }
  }

  stop() {
    const session = this.session;
    this.session = null;
    if (!session) return;
    cancelAnimationFrame(session.ticket);
    session.stream?.getTracks().forEach(track => track.stop());
    session.video.srcObject = null;
    const close = () => session.model?.close();
    Promise.resolve(session.inFlight).then(close).catch(error => console.warn(error));
  }
}
