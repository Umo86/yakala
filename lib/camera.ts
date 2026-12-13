import jsQR from "jsqr";
/**
 * Reads QR codes from the rear camera until stopped. This is the only place that
 * touches the camera, so a native Capacitor scanner can replace it later.
 */
export async function watch(
  video: HTMLVideoElement,
  found: (text: string) => void,
): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment" },
  });
  const canvas = document.createElement("canvas"),
    context = canvas.getContext("2d", { willReadFrequently: true })!;
  let timer: ReturnType<typeof setInterval>;
  const stop = () => {
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  try {
    video.srcObject = stream;
    await video.play();
  } catch (e) {
    stop();
    throw e;
  }
  timer = setInterval(() => {
    if (!video.videoWidth) return;
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = video.videoWidth * scale;
    canvas.height = video.videoHeight * scale;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(data, canvas.width, canvas.height);
    if (code?.data) {
      stop();
      found(code.data);
    }
  }, 150);
  return stop;
}
