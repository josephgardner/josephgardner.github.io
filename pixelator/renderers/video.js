// Sample the browser-decoded video into the editor's GIF frame format.
export async function importVideo(file, isCurrent) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  function waitFor(event, start) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(fail, 15000);
      function cleanup() {
        clearTimeout(timeout);
        video.removeEventListener(event, done);
        video.removeEventListener('error', fail);
      }
      function done() { cleanup(); resolve(); }
      function fail() { cleanup(); reject(new Error('Video decoding failed')); }
      video.addEventListener(event, done);
      video.addEventListener('error', fail);
      start();
    });
  }

  try {
    await waitFor('loadeddata', () => { video.src = url; });
    const {duration, videoWidth, videoHeight} = video;
    if (!Number.isFinite(duration) || duration <= 0 || !videoWidth || !videoHeight) {
      throw new Error('Invalid video dimensions or duration');
    }
    const count = Math.min(300, Math.ceil(duration * 12));
    const scale = Math.min(1, 640 / Math.max(videoWidth, videoHeight),
      Math.sqrt(64000000 / (count * videoWidth * videoHeight)));
    const frames = [];
    for (let index = 0; index < count; index++) {
      if (!isCurrent()) return;
      const time = duration * index / count;
      if (time !== video.currentTime) await waitFor('seeked', () => { video.currentTime = time; });
      if (!isCurrent()) return;
      const image = document.createElement('canvas');
      image.width = Math.max(1, Math.floor(videoWidth * scale));
      image.height = Math.max(1, Math.floor(videoHeight * scale));
      image.getContext('2d').drawImage(video, 0, 0, image.width, image.height);
      const start = Math.round(time * 100);
      const end = Math.round(duration * (index + 1) / count * 100);
      frames.push({image, delay: Math.min(655350, Math.max(10, (end - start) * 10)), edits: new Map()});
    }
    return {frames, repeat: 0};
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
