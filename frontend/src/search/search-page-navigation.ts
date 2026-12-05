/** Scrolls to the top before loading a separately requested result page. */
export function navigateToPage(
  page: number,
  loadPage: (page: number) => void,
): void {
  window.scrollTo({ top: 0, behavior: "smooth" });
  loadPage(page);
}
