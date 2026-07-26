import Typewriter from './Typewriter';
import FadeInChar from './FadeInChar';
import SlideInChar from './SlideInChar';
import ScalePopIn from './ScalePopIn';

import FadeOutChar from './FadeOutChar';
import SlideOutChar from './SlideOutChar';
import ShrinkOut from './ShrinkOut';
import WavyText from './WavyText';
import GlitchOut from './GlitchOut';
import BounceEffect from './BounceEffect';
import KeyframeBounceController from './KeyframeBounceController';

export const TEXT_EFFECTS = {
    [Typewriter.id]: Typewriter,
    [FadeInChar.id]: FadeInChar,
    [SlideInChar.id]: SlideInChar,
    [ScalePopIn.id]: ScalePopIn,
    [BounceEffect.id]: BounceEffect,
    [KeyframeBounceController.id]: KeyframeBounceController,

    [FadeOutChar.id]: FadeOutChar,
    [SlideOutChar.id]: SlideOutChar,
    [ShrinkOut.id]: ShrinkOut,
    [WavyText.id]: WavyText,
    [GlitchOut.id]: GlitchOut,
};

export const getEffectById = (id) => TEXT_EFFECTS[id];
export const getAllEffects = () => Object.values(TEXT_EFFECTS);
