// Mode: bug. Reproduce a defect step by step and end on the wrong state.
// The check is expected to FAIL here: a red badge in the video is the proof.
// Runs against the bundled demo page; copy it and swap in your app's locators and captions.
export default async (page, kit) => {
  await kit.step('1. Bestellübersicht mit Summe 100,00 €');
  await kit.highlight(page.locator('#total'), 'Ausgangswert', { ms: 1500 });

  await kit.step('2. Rabatt 10 % anwenden');
  await page.getByRole('button', { name: 'Rabatt 10 %' }).click();
  await kit.hold(500);

  // State the expectation, so the viewer knows what "wrong" means.
  const total = page.locator('#total');
  const ok = await kit.check('Summe sinkt auf 90,00 €', async () => (await total.textContent()).includes('90,00'));
  if (!ok) {
    await kit.zoomTo(total, { scale: 2.4, hold: 400 });
    await kit.highlight(total, 'Erwartet 90,00 €, angezeigt ' + (await total.textContent()), { color: '#e11d48', ms: 2600 });
    await kit.zoomOut();
  }
};
