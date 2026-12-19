const lens = document.querySelector('.faceoff-lens');

async function decodeImage(src) {
  const image = new Image();
  image.decoding = 'async';
  image.src = src;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error(`Face-off image has no dimensions: ${src}`);
  }
  return image;
}

async function loadFaceoffArtwork() {
  if (!lens) throw new Error('Face-off lens is missing.');
  const players = lens.querySelectorAll('.faceoff-player');
  const sticks = lens.querySelectorAll('img.faceoff-stick');
  const wrists = lens.querySelectorAll('.faceoff-wrist');
  if (players.length !== 2 || sticks.length !== 2 || wrists.length !== 4) {
    throw new Error('Face-off requires two players, two sticks and four glove layers.');
  }

  const [playerSheet, ...stickImages] = await Promise.all([
    decodeImage('./assets/faceoff-players.png'),
    ...[...sticks].map((stick) => decodeImage(stick.getAttribute('src')))
  ]);
  if (playerSheet.naturalWidth < playerSheet.naturalHeight * 1.5) {
    throw new Error('Face-off player sheet must contain two horizontally arranged players.');
  }
  sticks.forEach((stick, index) => {
    if (!stick.complete || stick.naturalWidth !== stickImages[index].naturalWidth) {
      throw new Error('A face-off stick image did not finish loading.');
    }
  });

  lens.dataset.artReady = 'true';
}

loadFaceoffArtwork().catch((error) => {
  if (lens) lens.dataset.artReady = 'error';
  console.error('Unable to load face-off artwork.', error);
});
