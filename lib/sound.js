// Subtle monochrome audio blips & phone haptic feedback (matches DominoesModal feel)

let audioCtx = null;

export function triggerFeedback(pattern = 12, tone = null) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
    if (tone && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;

      const blip = (freq, offset, dur, vol) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + offset);
        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.linearRampToValueAtTime(vol, now + offset + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.01);
      };

      if (tone === 'tap') {
        blip(440, 0, 0.04, 0.028);
      } else if (tone === 'move') {
        blip(520, 0, 0.055, 0.035);
      } else if (tone === 'capture') {
        blip(620, 0, 0.06, 0.045);
        blip(840, 0.05, 0.07, 0.045);
      } else if (tone === 'dice') {
        blip(300, 0, 0.035, 0.03);
        blip(420, 0.045, 0.035, 0.03);
        blip(360, 0.09, 0.04, 0.032);
      } else if (tone === 'turn') {
        blip(580, 0, 0.065, 0.04);
        blip(780, 0.075, 0.08, 0.045);
      } else if (tone === 'win') {
        blip(523, 0, 0.09, 0.05);
        blip(659, 0.085, 0.09, 0.05);
        blip(784, 0.17, 0.14, 0.06);
      } else if (tone === 'lose') {
        blip(392, 0, 0.1, 0.04);
        blip(330, 0.1, 0.14, 0.04);
      }
    }
  } catch (_) {}
}
