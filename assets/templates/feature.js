// Mode: feature. A short showcase for a rollout: one idea, one or two camera moves.
// Runs against the bundled demo page; copy it and swap in your app's locators and captions.
export default async (page, kit) => {
  await kit.intro({
    scenario: 'Demo-Shop mit drei Bestellungen, Beispieldaten ohne Backend',
    shows: 'Neu: Bestellungen mit einem Klick als CSV exportieren',
  });
  await kit.chapter('CSV-Export', 'Bestellungen mit einem Klick exportieren');

  // Show the starting point in action before the feature itself.
  const search = page.getByLabel('Kunde suchen');
  await kit.type(search, 'Hopper');
  await kit.hold(700);
  await search.fill('');

  await page.getByRole('button', { name: 'Export' }).click();
  const toast = page.getByRole('status');
  await toast.waitFor();

  // Zoom first, then highlight: the highlight is placed where the element is at that moment.
  await kit.zoomTo(toast, { scale: 1.8 });
  await kit.highlight(toast, 'Fertig in unter einer Sekunde');
  await kit.panTo(page.getByRole('cell', { name: '48,00 €' }));
  await kit.zoomOut();
  await kit.hold(600);
};
