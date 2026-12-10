// A single component on an empty page, such as a Storybook story. Record it with --crop, so the
// video is cut down to the component and whatever opens around it. No zoom or pan here: a zoom
// fills the frame and leaves nothing to cut.
// Runs against the bundled component page (--demo --url component.html); copy it and swap in your
// story's locators and captions.
export default async (page, kit) => {
  await kit.intro({
    scenario: 'Einzelne Komponente mit Beispieldaten: E-Mail-Feld mit Speichern-Button, ohne Backend',
    shows: 'Der Button erklärt sich per Tooltip, und eine ungültige Adresse wird am Feld gemeldet',
  });
  await kit.step('Der Button erklärt sich per Tooltip');
  await page.getByRole('button', { name: 'Speichern' }).hover();
  await kit.hold(1500);
  await kit.step('Ungültige Adresse eingeben und speichern');
  await kit.type(page.getByLabel('E-Mail-Adresse'), 'ada@');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await kit.check('Fehlermeldung erscheint', () => page.getByRole('alert').waitFor({ timeout: 2000 }));
  await kit.highlight(page.getByRole('alert'), 'Meldung direkt am Feld');
};
