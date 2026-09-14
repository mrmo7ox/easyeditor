import Typewriter from './Typewriter';
import FadeInChar from './FadeInChar';
import SlideInChar from './SlideInChar';
import ScalePopIn from './ScalePopIn';
import ScaleBounceEffect from './ScaleBounceEffect';
import WholeTextBounce from './WholeTextBounce';

import FadeOutChar from './FadeOutChar';
import SlideOutChar from './SlideOutChar';
import ShrinkOut from './ShrinkOut';
import WavyText from './WavyText';
import GlitchOut from './GlitchOut';
import BounceEffect from './BounceEffect';
import KeyframeBounceController from './KeyframeBounceController';

import LAYER_EFFECTS from '../effects/layer-effects';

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
};

// Add all 25 Layer Video Effects
LAYER_EFFECTS.forEach(fx => {
    TEXT_EFFECTS[fx.id] = fx;
});

export const getEffectById = (id) => TEXT_EFFECTS[id];
export const getAllEffects = () => Object.values(TEXT_EFFECTS);
