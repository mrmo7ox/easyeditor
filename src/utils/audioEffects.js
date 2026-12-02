import { isAudioEffect } from '../effects/effectCompatibility.js';

export const getAudioEffects = (track) => (track?.effects || []).filter((effect) => isAudioEffect(effect.id));

export function combineAudioStages(stages) {
    const effects = [];
    const transform = {};
    stages.forEach((stage, stageIndex) => {
        stage.effects.forEach((effect) => {
            const instanceId = `${stageIndex}_${effect.instanceId}`;
            const sourcePrefix = `effect_${effect.instanceId}_`;
            effects.push({ ...effect, instanceId });
            Object.keys(stage.transform || {}).forEach((key) => {
                if (key.startsWith(sourcePrefix)) transform[`effect_${instanceId}_${key.slice(sourcePrefix.length)}`] = stage.transform[key];
            });
        });
    });
    return { effects, transform };
}

export function generateReverbImpulseResponse(audioContext, duration = 2.5, decay = 2.5) {
    const sampleRate = audioContext.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = audioContext.createBuffer(2, length, sampleRate);
    const left = impulse.getChannelData(0);
    const right = impulse.getChannelData(1);

    for (let i = 0; i < length; i++) {
        const t = i / length;
        const envelope = Math.exp(-t * decay * 3.5);
        left[i] = (Math.random() * 2 - 1) * envelope;
        right[i] = (Math.random() * 2 - 1) * envelope;
    }
    return impulse;
}

export function makeDistortionCurve(amount = 50) {
    const k = Math.max(0, amount);
    const n_samples = 44100;
    const curve = new Float32Array(n_samples);
    const deg = Math.PI / 180;
    for (let i = 0; i < n_samples; ++i) {
        const x = (i * 2) / n_samples - 1;
        curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
}

export function buildAudioEffectChain(audioContext, effects = []) {
    const nodes = {
        input: audioContext.createGain(),
        output: audioContext.createGain()
    };
    
    let currentNode = nodes.input;

    effects.forEach(effect => {
        switch (effect.id) {
            case 'audio-eq': {
                const lowNode = audioContext.createBiquadFilter();
                lowNode.type = 'lowshelf';
                lowNode.frequency.value = 250;

                const midNode = audioContext.createBiquadFilter();
                midNode.type = 'peaking';
                midNode.frequency.value = 1000;
                midNode.Q.value = 0.8;

                const highNode = audioContext.createBiquadFilter();
                highNode.type = 'highshelf';
                highNode.frequency.value = 4000;

                currentNode.connect(lowNode);
                lowNode.connect(midNode);
                midNode.connect(highNode);
                
                currentNode = highNode;
                nodes[`eq_low_${effect.instanceId}`] = lowNode;
                nodes[`eq_mid_${effect.instanceId}`] = midNode;
                nodes[`eq_high_${effect.instanceId}`] = highNode;
                break;
            }
            case 'audio-lowpass': {
                const lpNode = audioContext.createBiquadFilter();
                lpNode.type = 'lowpass';
                lpNode.frequency.value = 5000;
                lpNode.Q.value = 1.0;

                currentNode.connect(lpNode);
                currentNode = lpNode;
                nodes[`lowpass_freq_${effect.instanceId}`] = lpNode;
                break;
            }
            case 'audio-highpass': {
                const hpNode = audioContext.createBiquadFilter();
                hpNode.type = 'highpass';
                hpNode.frequency.value = 500;
                hpNode.Q.value = 1.0;

                currentNode.connect(hpNode);
                currentNode = hpNode;
                nodes[`highpass_freq_${effect.instanceId}`] = hpNode;
                break;
            }
            case 'audio-distortion': {
                const waveShaper = audioContext.createWaveShaper();
                waveShaper.curve = makeDistortionCurve(50);
                waveShaper.oversample = '4x';

                const dryGain = audioContext.createGain();
                const wetGain = audioContext.createGain();
                const mergeNode = audioContext.createGain();

                currentNode.connect(dryGain);
                currentNode.connect(waveShaper);
                waveShaper.connect(wetGain);

                dryGain.connect(mergeNode);
                wetGain.connect(mergeNode);

                currentNode = mergeNode;
                nodes[`dist_shaper_${effect.instanceId}`] = waveShaper;
                nodes[`dist_dry_${effect.instanceId}`] = dryGain;
                nodes[`dist_wet_${effect.instanceId}`] = wetGain;
                break;
            }
            case 'audio-delay': {
                const delayNode = audioContext.createDelay(5.0);
                const feedbackGain = audioContext.createGain();
                const dryGain = audioContext.createGain();
                const wetGain = audioContext.createGain();
                const mergeNode = audioContext.createGain();

                currentNode.connect(dryGain);
                currentNode.connect(delayNode);

                delayNode.connect(feedbackGain);
                feedbackGain.connect(delayNode);

                delayNode.connect(wetGain);

                dryGain.connect(mergeNode);
                wetGain.connect(mergeNode);

                currentNode = mergeNode;
                nodes[`delay_time_${effect.instanceId}`] = delayNode;
                nodes[`delay_feedback_${effect.instanceId}`] = feedbackGain;
                nodes[`delay_dry_${effect.instanceId}`] = dryGain;
                nodes[`delay_wet_${effect.instanceId}`] = wetGain;
                break;
            }
            case 'audio-reverb': {
                const convolverNode = audioContext.createConvolver();
                if (!audioContext._reverbImpulse) {
                    audioContext._reverbImpulse = generateReverbImpulseResponse(audioContext);
                }
                convolverNode.buffer = audioContext._reverbImpulse;
                
                const dryGain = audioContext.createGain();
                const wetGain = audioContext.createGain();
                const mergeNode = audioContext.createGain();

                currentNode.connect(dryGain);
                currentNode.connect(convolverNode);
                convolverNode.connect(wetGain);

                dryGain.connect(mergeNode);
                wetGain.connect(mergeNode);

                currentNode = mergeNode;
                nodes[`reverb_dry_${effect.instanceId}`] = dryGain;
                nodes[`reverb_wet_${effect.instanceId}`] = wetGain;
                break;
            }
            case 'audio-pan': {
                if (audioContext.createStereoPanner) {
                    const pannerNode = audioContext.createStereoPanner();
                    currentNode.connect(pannerNode);
                    currentNode = pannerNode;
                    nodes[`pan_${effect.instanceId}`] = pannerNode;
                }
                break;
            }
            case 'audio-noise-reduction': {
                const hpNode = audioContext.createBiquadFilter();
                hpNode.type = 'highpass';
                hpNode.frequency.value = 80;

                const lpNode = audioContext.createBiquadFilter();
                lpNode.type = 'lowpass';
                lpNode.frequency.value = 12000;

                const compNode = audioContext.createDynamicsCompressor();
                compNode.threshold.value = -35;
                compNode.knee.value = 10;
                compNode.ratio.value = 12;
                compNode.attack.value = 0.003;
                compNode.release.value = 0.25;

                currentNode.connect(hpNode);
                hpNode.connect(compNode);
                compNode.connect(lpNode);

                currentNode = lpNode;
                nodes[`noise_hp_${effect.instanceId}`] = hpNode;
                nodes[`noise_lp_${effect.instanceId}`] = lpNode;
                nodes[`noise_comp_${effect.instanceId}`] = compNode;
                break;
            }
        }
    });

    currentNode.connect(nodes.output);
    return nodes;
}

export function updateAudioEffectChain(audioContext, nodes, effects, transform, isOffline = false, currentTimeOffset = 0) {
    if (!effects || effects.length === 0 || !nodes) return;

    const now = audioContext ? audioContext.currentTime : 0;

    effects.forEach(effect => {
        const getVal = (id, def) => transform[`effect_${effect.instanceId}_${id}`] ?? def;

        const setValue = (param, value) => {
            if (!param) return;
            if (isOffline) {
                param.setValueAtTime(value, currentTimeOffset);
            } else {
                param.setTargetAtTime(value, now, 0.015);
            }
        };

        switch (effect.id) {
            case 'audio-eq': {
                const low = getVal('low', 0);
                const mid = getVal('mid', 0);
                const high = getVal('high', 0);

                setValue(nodes[`eq_low_${effect.instanceId}`]?.gain, low);
                setValue(nodes[`eq_mid_${effect.instanceId}`]?.gain, mid);
                setValue(nodes[`eq_high_${effect.instanceId}`]?.gain, high);
                break;
            }
            case 'audio-lowpass': {
                const freq = getVal('frequency', 5000);
                setValue(nodes[`lowpass_freq_${effect.instanceId}`]?.frequency, freq);
                break;
            }
            case 'audio-highpass': {
                const freq = getVal('frequency', 500);
                setValue(nodes[`highpass_freq_${effect.instanceId}`]?.frequency, freq);
                break;
            }
            case 'audio-distortion': {
                const drive = getVal('drive', 50);
                const mix = getVal('mix', 50) / 100;
                
                const shaper = nodes[`dist_shaper_${effect.instanceId}`];
                if (shaper) shaper.curve = makeDistortionCurve(drive);

                setValue(nodes[`dist_dry_${effect.instanceId}`]?.gain, 1 - mix);
                setValue(nodes[`dist_wet_${effect.instanceId}`]?.gain, mix);
                break;
            }
            case 'audio-delay': {
                const time = Math.max(0.01, Math.min(5.0, getVal('time', 0.5)));
                const feedback = Math.min(0.85, getVal('feedback', 30) / 100);
                const mix = getVal('mix', 50) / 100;

                setValue(nodes[`delay_time_${effect.instanceId}`]?.delayTime, time);
                setValue(nodes[`delay_feedback_${effect.instanceId}`]?.gain, feedback);
                setValue(nodes[`delay_dry_${effect.instanceId}`]?.gain, 1 - mix);
                setValue(nodes[`delay_wet_${effect.instanceId}`]?.gain, mix);
                break;
            }
            case 'audio-reverb': {
                const amount = getVal('amount', 50) / 100;

                setValue(nodes[`reverb_dry_${effect.instanceId}`]?.gain, 1 - amount);
                setValue(nodes[`reverb_wet_${effect.instanceId}`]?.gain, amount);
                break;
            }
            case 'audio-pan': {
                const pan = Math.max(-1, Math.min(1, getVal('pan', 0) / 100));
                setValue(nodes[`pan_${effect.instanceId}`]?.pan, pan);
                break;
            }
            case 'audio-noise-reduction': {
                const strength = Math.max(0, Math.min(100, getVal('strength', 50))) / 100;
                const hpFreq = 40 + strength * 120;
                const lpFreq = 16000 - strength * 8000;
                const threshold = -50 + strength * 30;

                setValue(nodes[`noise_hp_${effect.instanceId}`]?.frequency, hpFreq);
                setValue(nodes[`noise_lp_${effect.instanceId}`]?.frequency, lpFreq);
                setValue(nodes[`noise_comp_${effect.instanceId}`]?.threshold, threshold);
                break;
            }
        }
    });
}
