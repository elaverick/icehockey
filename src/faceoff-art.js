const lens = document.querySelector('.faceoff-lens');

async function loadFaceoffArtwork() {
  if (!lens) throw new Error('Face-off lens is missing.');
  const layers = [...lens.querySelectorAll('.faceoff-art-piece')];
  const players = layers.filter((layer) => layer.classList.contains('faceoff-player'));
  const sticks = layers.filter((layer) => layer.classList.contains('faceoff-stick'));
  const gloves = layers.filter((layer) => layer.classList.contains('faceoff-wrist'));

  if (players.length !== 2 || sticks.length !== 2 || gloves.length !== 4 || layers.length !== 8) {
    throw new Error('Face-off requires two player bodies, two sticks and four glove layers.');
  }

  await Promise.all(layers.map((layer) => layer.decode()));
  for (const layer of layers) {
    if (!layer.complete || !layer.naturalWidth || !layer.naturalHeight) {
      throw new Error(`Face-off artwork did not load: ${layer.currentSrc || layer.src}`);
    }
  }

  lens.dataset.artReady = 'true';
}

loadFaceoffArtwork().catch((error) => {
  if (lens) lens.dataset.artReady = 'error';
  console.error('Unable to load face-off artwork.', error);
});
