import type { Food } from '../food';
import {
  EMPTY_FOOD_FORM,
  FOOD_BRAND_MAX_LENGTH,
  FOOD_NAME_MAX_LENGTH,
  foodFormSchema,
  foodToFormValues,
  isFoodFormErrorCode,
  toFoodInput,
  type FoodFormValues,
} from '../food-form';

const VALID: FoodFormValues = {
  name: 'Pechuga de pollo',
  brand: '',
  kcal: '165',
  proteinG: '31',
  carbsG: '0',
  fatG: '3,6',
  fiberG: '',
};

const form = (overrides: Partial<FoodFormValues>): FoodFormValues => ({ ...VALID, ...overrides });

/** El código de error de cada campo con aviso (el primero de cada uno, como lo enseña el formulario). */
function errorsOf(values: FoodFormValues): Record<string, string> {
  const result = foodFormSchema.safeParse(values);
  if (result.success) {
    return {};
  }
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0]);
    errors[field] ??= issue.message;
  }
  return errors;
}

describe('foodFormSchema', () => {
  it('acepta un alimento completo, con coma o con punto', () => {
    expect(errorsOf(VALID)).toEqual({});
    expect(errorsOf(form({ fatG: '3.6', kcal: '72,5' }))).toEqual({});
  });

  it('«72,5» se acepta en cualquier campo numérico', () => {
    expect(
      errorsOf(
        form({ kcal: '72,5', proteinG: '72,5', carbsG: '0,5', fatG: '0,5', fiberG: '72,5' }),
      ),
    ).toEqual({});
  });

  it('un formulario vacío pide el nombre y los cuatro valores obligatorios, no la fibra ni la marca', () => {
    expect(errorsOf(EMPTY_FOOD_FORM)).toEqual({
      name: 'nameRequired',
      kcal: 'required',
      proteinG: 'required',
      carbsG: 'required',
      fatG: 'required',
    });
  });

  it('el nombre de solo espacios no vale, y con espacios en los extremos sí', () => {
    expect(errorsOf(form({ name: '   ' }))).toEqual({ name: 'nameRequired' });
    expect(errorsOf(form({ name: '  Arroz  ' }))).toEqual({});
  });

  it('el nombre y la marca tienen tope, contado en caracteres y no en unidades UTF-16', () => {
    expect(errorsOf(form({ name: 'a'.repeat(FOOD_NAME_MAX_LENGTH) }))).toEqual({});
    expect(errorsOf(form({ name: 'a'.repeat(FOOD_NAME_MAX_LENGTH + 1) }))).toEqual({
      name: 'nameTooLong',
    });
    expect(errorsOf(form({ name: '😀'.repeat(FOOD_NAME_MAX_LENGTH) }))).toEqual({});
    expect(errorsOf(form({ brand: 'b'.repeat(FOOD_BRAND_MAX_LENGTH) }))).toEqual({});
    expect(errorsOf(form({ brand: 'b'.repeat(FOOD_BRAND_MAX_LENGTH + 1) }))).toEqual({
      brand: 'brandTooLong',
    });
  });

  it('un valor que no es un número es «numberInvalid»', () => {
    expect(errorsOf(form({ kcal: 'abc', proteinG: '1,2,3', carbsG: '-1', fiberG: '1e2' }))).toEqual(
      {
        kcal: 'numberInvalid',
        proteinG: 'numberInvalid',
        carbsG: 'numberInvalid',
        fiberG: 'numberInvalid',
      },
    );
  });

  describe('rangos (los de la base de datos)', () => {
    it('las kcal van de 0 a 1000', () => {
      expect(errorsOf(form({ kcal: '0' }))).toEqual({});
      expect(errorsOf(form({ kcal: '1000' }))).toEqual({});
      expect(errorsOf(form({ kcal: '1000,01' }))).toEqual({ kcal: 'kcalRange' });
      expect(errorsOf(form({ kcal: '1001' }))).toEqual({ kcal: 'kcalRange' });
    });

    it('cada macro va de 0 a 100', () => {
      expect(errorsOf(form({ proteinG: '100', carbsG: '0', fatG: '0' }))).toEqual({});
      expect(errorsOf(form({ proteinG: '100,01', carbsG: '0', fatG: '0' }))).toEqual({
        proteinG: 'macroRange',
      });
      expect(errorsOf(form({ carbsG: '101', proteinG: '0', fatG: '0' }))).toEqual({
        carbsG: 'macroRange',
      });
      expect(errorsOf(form({ fatG: '150', proteinG: '0', carbsG: '0' }))).toEqual({
        fatG: 'macroRange',
      });
    });

    it('la fibra va de 0 a 100 y es opcional', () => {
      expect(errorsOf(form({ fiberG: '100' }))).toEqual({});
      expect(errorsOf(form({ fiberG: '100,01' }))).toEqual({ fiberG: 'fiberRange' });
    });

    it('un decimal de más que redondea fuera de rango cuenta ya como fuera de rango', () => {
      expect(errorsOf(form({ proteinG: '100,004', carbsG: '0', fatG: '0' }))).toEqual({});
      expect(errorsOf(form({ proteinG: '100,005', carbsG: '0', fatG: '0' }))).toEqual({
        proteinG: 'macroRange',
      });
    });
  });

  describe('suma de macros', () => {
    it('hasta 101 g se acepta (1 g de margen por los redondeos)', () => {
      expect(errorsOf(form({ proteinG: '50', carbsG: '30', fatG: '21' }))).toEqual({});
    });

    it('más de 101 g es «macrosTooHigh» y se enseña en las grasas', () => {
      expect(errorsOf(form({ proteinG: '50', carbsG: '30', fatG: '21,01' }))).toEqual({
        fatG: 'macrosTooHigh',
      });
      expect(errorsOf(form({ proteinG: '60', carbsG: '50', fatG: '20' }))).toEqual({
        fatG: 'macrosTooHigh',
      });
    });

    it('la suma no acumula errores de coma flotante (0,01 + 65,4 + 35,59)', () => {
      // 0,01 + 65,4 + 35,59 = 101,00000000000001 en coma flotante: en centésimas son exactamente 10100.
      expect(errorsOf(form({ proteinG: '0,01', carbsG: '65,4', fatG: '35,59' }))).toEqual({});
    });

    it('si un macro ya tiene su aviso no se añade el de la suma', () => {
      expect(errorsOf(form({ proteinG: '150', carbsG: '90', fatG: '90' }))).toEqual({
        proteinG: 'macroRange',
      });
      expect(errorsOf(form({ proteinG: 'x', carbsG: '90', fatG: '90' }))).toEqual({
        proteinG: 'numberInvalid',
      });
    });
  });
});

describe('toFoodInput', () => {
  it('convierte los textos en números (coma decimal) y recorta el nombre', () => {
    expect(toFoodInput(form({ name: '  Arroz  ', kcal: '72,5', proteinG: '2,7' }))).toEqual({
      name: 'Arroz',
      brand: null,
      kcal: 72.5,
      proteinG: 2.7,
      carbsG: 0,
      fatG: 3.6,
      fiberG: null,
    });
  });

  it('la marca vacía o de espacios es null, y con texto se recorta', () => {
    expect(toFoodInput(form({ brand: '   ' }))?.brand).toBeNull();
    expect(toFoodInput(form({ brand: ' Danone ' }))?.brand).toBe('Danone');
  });

  it('la fibra vacía es null (sin dato), y «0» es un cero', () => {
    expect(toFoodInput(form({ fiberG: '' }))?.fiberG).toBeNull();
    expect(toFoodInput(form({ fiberG: '0' }))?.fiberG).toBe(0);
    expect(toFoodInput(form({ fiberG: '2,4' }))?.fiberG).toBe(2.4);
  });

  it('redondea los decimales de más como la base de datos (empate hacia arriba)', () => {
    const input = toFoodInput(
      form({ kcal: '72,555', proteinG: '1,005', carbsG: '0,004', fatG: '8,345' }),
    );
    expect(input).toMatchObject({ kcal: 72.56, proteinG: 1.01, carbsG: 0, fatG: 8.35 });
  });

  it('devuelve null si el formulario no es válido', () => {
    expect(toFoodInput(EMPTY_FOOD_FORM)).toBeNull();
    expect(toFoodInput(form({ kcal: '2000' }))).toBeNull();
    expect(toFoodInput(form({ proteinG: '60', carbsG: '50', fatG: '20' }))).toBeNull();
  });
});

describe('foodToFormValues', () => {
  const food: Food = {
    id: 'f-1',
    name: 'Yogur natural',
    brand: 'Danone',
    kcal: 72.5,
    proteinG: 4.3,
    carbsG: 5,
    fatG: 3.25,
    fiberG: null,
    source: 'custom',
    isOwn: true,
  };

  it('escribe los números con coma decimal y sin ceros de relleno', () => {
    expect(foodToFormValues(food)).toEqual({
      name: 'Yogur natural',
      brand: 'Danone',
      kcal: '72,5',
      proteinG: '4,3',
      carbsG: '5',
      fatG: '3,25',
      fiberG: '',
    });
  });

  it('la marca nula es el campo vacío, y la fibra con valor sale escrita', () => {
    expect(foodToFormValues({ ...food, brand: null, fiberG: 0 })).toMatchObject({
      brand: '',
      fiberG: '0',
    });
  });

  it('ida y vuelta: lo que sale del alimento se guarda igual', () => {
    expect(toFoodInput(foodToFormValues(food))).toEqual({
      name: 'Yogur natural',
      brand: 'Danone',
      kcal: 72.5,
      proteinG: 4.3,
      carbsG: 5,
      fatG: 3.25,
      fiberG: null,
    });
  });
});

describe('isFoodFormErrorCode', () => {
  it('reconoce los códigos y nada más', () => {
    expect(isFoodFormErrorCode('kcalRange')).toBe(true);
    expect(isFoodFormErrorCode('Too small')).toBe(false);
    expect(isFoodFormErrorCode(undefined)).toBe(false);
  });
});
