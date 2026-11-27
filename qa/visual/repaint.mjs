export async function repaint(page) {
  const previous = await page.evaluate(() => {
    const root = document.documentElement;
    const value = root.style.getPropertyValue('opacity');
    const priority = root.style.getPropertyPriority('opacity');
    const hadStyle = root.hasAttribute('style');
    root.style.setProperty('opacity', '0', 'important');
    return { value, priority, hadStyle };
  });
  // Request one actual compositor frame, then restore the identical inline
  // property. This also works when the storefront's RAF clock is paused.
  await page.screenshot({ animations: 'allow', caret: 'hide' });
  await page.evaluate(({ value, priority, hadStyle }) => {
    const root = document.documentElement;
    root.style.setProperty('opacity', value, priority);
    if (!hadStyle && !root.style.length) root.removeAttribute('style');
  }, previous);
}
