const lens = document.querySelector('.faceoff-lens');
const layers = document.querySelectorAll('.faceoff-art-layer');

async function loadFaceoffArtwork() {
  if (!lens || layers.length !== 4) throw new Error('Face-off artwork layers are missing.');
  const response = await fetch('./assets/faceoff-layers.avif.base64', { cache: 'force-cache' });
  if (!response.ok) throw new Error(`Face-off artwork request failed: ${response.status}`);
  const encoded = (await response.text()).trim();
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'image/avif' });
  const bitmap = await createImageBitmap(blob);
  if (bitmap.width !== 320 || bitmap.height !== 320) {
    bitmap.close();
    throw new Error('Face-off atlas has unexpected dimensions.');
  }
  bitmap.close();

  const url = URL.createObjectURL(new Blob([blob], { type: 'image/avif' }));
  for (const layer of layers) layer.style.backgroundImage = `url("${url}")`;
  lens.dataset.artReady = 'true';
}

loadFaceoffArtwork().catch((error) => {
  if (lens) lens.dataset.artReady = 'error';
  console.error('Unable to load face-off artwork.', error);
});
