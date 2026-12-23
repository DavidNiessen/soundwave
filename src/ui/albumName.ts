/** A song's album as it is shown. One without an album is a single, named after the song as music shops do. */
export const albumName = (song: { title: string; album?: string }) => song.album?.trim() || `${song.title.trim()} - Single`;
