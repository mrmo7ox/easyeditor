import WavyText from './WavyText';
import Typewriter from './Typewriter';

export const TEXT_EFFECTS = {
    [WavyText.id]: WavyText,
    [Typewriter.id]: Typewriter
};

export const getEffectById = (id) => TEXT_EFFECTS[id];
export const getAllEffects = () => Object.values(TEXT_EFFECTS);
