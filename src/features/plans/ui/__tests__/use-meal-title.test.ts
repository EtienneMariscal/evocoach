import { renderHook } from '@testing-library/react-native';

import '@/core/i18n';

import { useMealTitle } from '../use-meal-title';

describe('useMealTitle', () => {
  it.each([
    ['sin nombre, el tipo', null, 'Comida'],
    ['con nombre, los dos', 'Paella', 'Paella · Comida'],
    ['un nombre igual al tipo no se repite', 'Comida', 'Comida'],
    ['tampoco escrito de otra forma', ' comida ', 'Comida'],
  ])('%s', async (_case, label, title) => {
    const { result } = await renderHook(() => useMealTitle());
    expect(result.current({ mealType: 'lunch', label })).toBe(title);
  });
});
