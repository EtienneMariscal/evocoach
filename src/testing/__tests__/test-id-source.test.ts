import { hasTestId } from '../test-id-source';

describe('búsqueda de un testID en el código', () => {
  it('reconoce las tres formas literales', () => {
    expect(hasTestId('<A testID="x1" />', 'x1')).toBe(true);
    expect(hasTestId("<A testID='x2' />", 'x2')).toBe(true);
    expect(hasTestId("<A testID={'x3'} />", 'x3')).toBe(true);
    expect(hasTestId('<A testID="x1" />', 'x')).toBe(false);
  });

  it('reconoce el testID del botón de una pestaña (opción de pantalla, solo literal)', () => {
    const source =
      '<Tabs.Screen name="clients" options={{ tabBarButtonTestID: \'tab-clients\' }} />';
    expect(hasTestId(source, 'tab-clients')).toBe(true);
    expect(hasTestId('options={{ tabBarButtonTestID: "tab-plan" }}', 'tab-plan')).toBe(true);
    expect(hasTestId(source, 'tab-client')).toBe(false);
    expect(hasTestId(source, 'clients')).toBe(false);
    // Una opción con otro nombre no vale: solo `tabBarButtonTestID` pone el id en el botón.
    expect(hasTestId("options={{ tabBarTestID: 'tab-library' }}", 'tab-library')).toBe(false);
  });

  it('reconoce un testID de plantilla con su parte fija y no otro id', () => {
    const source = "const PURPOSES = ['terms']; <A testID={`consent-${purpose}`} />";
    expect(hasTestId(source, 'consent-terms')).toBe(true);
    expect(hasTestId(source, 'consent-')).toBe(false);
    expect(hasTestId(source, 'row-1')).toBe(false);
  });

  it('el valor del hueco tiene que existir entre comillas en el código: una errata no vale', () => {
    const source = "const PURPOSES = ['terms']; <A testID={`consent-${purpose}`} />";
    expect(hasTestId(source, 'consent-termz')).toBe(false);
    expect(hasTestId(`const P = "terms"; <A testID={\`consent-\${p}\`} />`, 'consent-terms')).toBe(
      true,
    );
  });

  it('un número solo vale si el hueco parece un índice', () => {
    const index = '<A testID={`client-row-${index}`} />';
    expect(hasTestId(index, 'client-row-0')).toBe(true);
    expect(hasTestId(index, 'client-row-x')).toBe(false);
    expect(hasTestId('<A testID={`row-${i}`} />', 'row-3')).toBe(true);
    // `purpose` no es un índice: `consent-1` no existe aunque sea un número.
    const purpose = "const P = ['terms']; <A testID={`consent-${purpose}`} />";
    expect(hasTestId(purpose, 'consent-1')).toBe(false);
  });

  it('una plantilla dentro de un hueco no corta la captura', () => {
    const source = "<A testID={`row-${a ? `x-${b}` : 'y'}`} /><B testID={`otro-${c}`} />";
    expect(hasTestId(source, 'row-7')).toBe(false);
    expect(hasTestId(source, 'fila-7')).toBe(false);
    expect(hasTestId("const Y = '7'; " + source, 'row-7')).toBe(true);
    expect(hasTestId("const C = '3'; " + source, 'otro-3')).toBe(true);
  });

  it('una plantilla que se transforma (`.toLowerCase()`) no es un id fijo y no se acepta', () => {
    expect(hasTestId('<A testID={`row-${i}`.toLowerCase()} />', 'row-7')).toBe(false);
  });

  it('un hueco con llaves dentro no rompe la plantilla', () => {
    const source = "const K = ['uno']; <A testID={`row-${items.find((i) => ({ a: i }))?.key}`} />";
    expect(hasTestId(source, 'row-uno')).toBe(true);
    expect(hasTestId(source, 'row-dos')).toBe(false);
  });

  it('una llave dentro de un texto del hueco no descuadra el conteo', () => {
    const source = "const V = ['ok']; <A testID={`row-${a ? '}' : b}`} />";
    expect(hasTestId(source, 'row-ok')).toBe(true);
    expect(hasTestId(source, 'row-no')).toBe(false);
    expect(hasTestId("<A testID={`row-${a ? '{' : b}-${c}`} />", 'row-x-y')).toBe(true);
  });

  it('una comilla escapada dentro del hueco no cierra su texto', () => {
    const source = "const V = ['ok']; <A testID={`row-${a ? 'x\\'}' : b}`} />";
    expect(hasTestId(source, 'row-ok')).toBe(true);
    expect(hasTestId(source, 'row-no')).toBe(false);
  });

  it('con varios huecos basta con la parte fija', () => {
    expect(hasTestId('<A testID={`row-${a}-${b}`} />', 'row-1-2')).toBe(true);
    expect(hasTestId('<A testID={`row-${a}-${b}`} />', 'fila-1-2')).toBe(false);
    expect(hasTestId('<A testID={`row-${a}-${b}`} />', 'row--')).toBe(false);
  });

  // Maestro toma `id:` como expresión regular: un flujo que no conoce el uuid de un ejercicio escribe `set-weight-.*-1`.
  it('un id con una expresión regular de Maestro vale si casa con una plantilla de varios huecos', () => {
    const source = '<A testID={`set-weight-${exercise.id}-${setIndex}`} />';
    expect(hasTestId(source, 'set-weight-.*-1')).toBe(true);
    expect(hasTestId(source, 'set-weigth-.*-1')).toBe(false);
    expect(hasTestId(source, 'set-reps-.*-1')).toBe(false);
  });

  it('una parte fija corta casa con muchos ids: cada familia de ids lleva la suya', () => {
    expect(hasTestId('<A testID={`set-${a}-${b}`} />', 'set-rep-.*-1')).toBe(true);
    expect(hasTestId('<A testID={`set-row-${a}-${b}`} />', 'set-rep-.*-1')).toBe(false);
  });

  it('una plantilla sin texto fijo no hace que cualquier id valga', () => {
    expect(hasTestId('<A testID={`${id}`} />', 'cualquier-cosa')).toBe(false);
  });

  it('una plantilla cuya parte fija son solo signos (`${a}-${b}`) tampoco', () => {
    expect(hasTestId('<A testID={`${a}-${b}`} />', 'cualquier-cosa')).toBe(false);
    expect(hasTestId('<A testID={`${a}-${b}`} />', 'start-workuot')).toBe(false);
    // Con una letra o una cifra fija ya identifica una familia de ids.
    expect(hasTestId('<A testID={`${a}-fila-${b}`} />', 'x-fila-1')).toBe(true);
  });

  it('los signos de la parte fija no son una expresión regular', () => {
    const source = "const X = '1'; <A testID={`a.b-${id}`} />";
    expect(hasTestId(source, 'a.b-1')).toBe(true);
    expect(hasTestId(source, 'axb-1')).toBe(false);
  });
});
