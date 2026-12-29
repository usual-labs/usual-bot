/**
 * Pages outside the apps, through Usual's link forwarder: where each goes can change without a new version.
 * The names are in versions people have, so a link's name has to stay.
 */
export type UsualLink = 'mac' | 'bot-guide' | 'hermes' | 'hermes-guide' | 'nous-portal'

export const usualLink = (name: UsualLink, from: 'mac' | 'iphone') => `https://l.usual.dev/${name}?utm_source=${from}`
