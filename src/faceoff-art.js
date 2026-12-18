const lens = document.querySelector('.faceoff-lens');
const layers = document.querySelectorAll('.faceoff-art-layer');

async function loadFaceoffArtwork() {
  if (!lens || layers.length !== 4) throw new Error('Face-off artwork layers are missing.');
  const response = await fetch('./assets/faceoff-layers.avif', { cache: 'force-cache' });
  if (!response.ok) throw new Error(`Face-off artwork request failed: ${response.status}`);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  if (bitmap.width !== 1774 || bitmap.height !== 1774) {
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
