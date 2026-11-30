import Typewriter from './Typewriter.js';
import FadeInChar from './FadeInChar.js';
import SlideInChar from './SlideInChar.js';
import ScalePopIn from './ScalePopIn.js';
import ScaleBounceEffect from './ScaleBounceEffect.js';
import WholeTextBounce from './WholeTextBounce.js';

import FadeOutChar from './FadeOutChar.js';
import SlideOutChar from './SlideOutChar.js';
import ShrinkOut from './ShrinkOut.js';
import WavyText from './WavyText.js';
import GlitchOut from './GlitchOut.js';
import ScrambleText from './ScrambleText.js';
import ColorSweep from './ColorSweep.js';
import BounceEffect from './BounceEffect.js';
import KeyframeBounceController from './KeyframeBounceController.js';

import LAYER_EFFECTS from '../effects/layer-effects.js';

export const TEXT_EFFECTS = {
    [Typewriter.id]: Typewriter,
    [FadeInChar.id]: FadeInChar,
    [SlideInChar.id]: SlideInChar,
    [ScalePopIn.id]: ScalePopIn,
    [ScaleBounceEffect.id]: ScaleBounceEffect,
    [WholeTextBounce.id]: WholeTextBounce,
    [BounceEffect.id]: BounceEffect,
    [KeyframeBounceController.id]: KeyframeBounceController,

    [FadeOutChar.id]: FadeOutChar,
    [SlideOutChar.id]: SlideOutChar,
    [ShrinkOut.id]: ShrinkOut,
    [WavyText.id]: WavyText,
    [GlitchOut.id]: GlitchOut,
    [ScrambleText.id]: ScrambleText,
    [ColorSweep.id]: ColorSweep,
};

LAYER_EFFECTS.forEach(fx => {
    TEXT_EFFECTS[fx.id] = fx;
});

export const getEffectById = (id) => TEXT_EFFECTS[id];
export const getAllEffects = () => Object.values(TEXT_EFFECTS);
