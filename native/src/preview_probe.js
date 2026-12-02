(() => {
  const img = document.querySelector("img");
  const audio = document.querySelector("audio");
  const video = document.querySelector("video");
  const frame = document.querySelector("iframe");
  let frameText = null;
  try { frameText = frame?.contentDocument?.body?.innerText?.slice(0, 2000) ?? null; } catch {}
  return { path: new URLSearchParams(location.search).get("path"), text: document.body.innerText.slice(0, 2000),
    image: img ? { width: img.naturalWidth, height: img.naturalHeight, complete: img.complete } : null,
    audio: audio ? { state: audio.readyState, duration: audio.duration, error: audio.error?.message } : null,
    video: video ? { state: video.readyState, duration: video.duration, width: video.videoWidth, height: video.videoHeight, error: video.error?.message } : null,
    frame: frame ? { src: frame.src, html: frame.srcdoc, text: frameText } : null };
})()
