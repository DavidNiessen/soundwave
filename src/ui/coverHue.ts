/** The hue a song without cover art gets, from its title: always the same one for the same song. */
export const hueFor = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
