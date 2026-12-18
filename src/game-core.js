export const PERIOD_SECONDS = 300;
export const CLOCK_RATE = 4;
export const WORLD = Object.freeze({ width: 2600, height: 1680, left: 90, right: 2510, top: 260, bottom: 1420, centreX: 1300, centreY: 840 });

// Leave a proper end-zone behind each goal: nets sit on the goal line rather
// than against the end boards, so skaters can route behind them.
export const GOAL_LINE_LEFT_X = WORLD.left + 270;
export const GOAL_LINE_RIGHT_X = WORLD.right - 270;
export const GOAL_HALF_WIDTH = 91;
export const NET_DEPTH = 96;

export function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
export function normalize(x, y) { const length = Math.hypot(x, y); return length > 0.0001 ? { x: x / length, y: y / length } : { x: 0, y: 0 }; }
export function directionIndex(x, y) {
  if (Math.hypot(x, y) < 0.0001) return 0;
  // Atlas columns: N, NE, E, SE, S, SW, W, NW.
  return ((Math.round((Math.atan2(y, x) + Math.PI / 2) / (Math.PI / 4)) % 8) + 8) % 8;
}
export function formatClock(seconds) { const safe = Math.max(0, Math.ceil(seconds)); return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0'); }
export function shotVelocity(aimX, aimY, power = 1, speed = 680) { const d = normalize(aimX, aimY); const v = speed * clamp(power, 0.4, 1.25); return { x: d.x * v, y: d.y * v }; }

export function isGoalLineCrossing({ oldX, newX, oldY, newY, attackDirection, goalHalfWidth = GOAL_HALF_WIDTH, goalY = WORLD.centreY }) {
  const lineX = attackDirection > 0 ? GOAL_LINE_RIGHT_X : GOAL_LINE_LEFT_X;
  const crossedFromIce = attackDirection > 0
    ? oldX < lineX && newX >= lineX
    : oldX > lineX && newX <= lineX;
  if (!crossedFromIce || Math.abs(newX - oldX) < 0.0001) return false;
  const amount = (lineX - oldX) / (newX - oldX);
  const crossingY = oldY + (newY - oldY) * amount;
  return Math.abs(crossingY - goalY) <= goalHalfWidth;
}

export function isIcingAttempt({ launchX, puckX, attackDirection, crossedRedLine, touchedAfterLaunch }) {
  if (touchedAfterLaunch || !crossedRedLine) return false;
  const launchedFromOwnHalf = attackDirection > 0 ? launchX < WORLD.centreX : launchX > WORLD.centreX;
  const crossedOpposingGoalLine = attackDirection > 0 ? puckX >= GOAL_LINE_RIGHT_X : puckX <= GOAL_LINE_LEFT_X;
  return launchedFromOwnHalf && crossedOpposingGoalLine;
}
export function resolveBoardBounce(position, velocity, min, max, restitution = 0.72) {
  if (position < min) return { position: min, velocity: Math.abs(velocity) * restitution };
  if (position > max) return { position: max, velocity: -Math.abs(velocity) * restitution };
  return { position, velocity };
}
export function accelerate(current, input, maxSpeed, rate, drag, dt) {
  const direction = normalize(input.x, input.y); let x = current.x + direction.x * rate * dt; let y = current.y + direction.y * rate * dt;
  if (!direction.x && !direction.y) { const damp = Math.exp(-drag * dt); x *= damp; y *= damp; }
  const speed = Math.hypot(x, y); if (speed > maxSpeed) { x = x / speed * maxSpeed; y = y / speed * maxSpeed; }
  return { x, y };
}

export const FACEOFF_DURATION_SECONDS = 3;

export function updateFaceoffAdvantage(progress, deltaSeconds, homeButtonPressed = false) {
  const safeDelta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  const buttonBoost = homeButtonPressed ? 0.16 : 0;
  const opponentPressure = safeDelta * 0.20;
  return clamp(progress + buttonBoost - opponentPressure, -1, 1);
}

export function faceoffWinProbability(progress) {
  return clamp(0.5 + clamp(progress, -1, 1) * 0.44, 0.06, 0.94);
}

export function resolveFaceoffWinner(progress, randomValue = Math.random()) {
  const advantage = clamp(progress, -1, 1);
  if (advantage >= 1) return 0;
  if (advantage <= -1) return 1;
  return randomValue < faceoffWinProbability(advantage) ? 0 : 1;
}
