/** Leaves the page. A module of its own because browsers do not let tests replace it. */
export const goTo = (url: string): void => location.assign(url);
