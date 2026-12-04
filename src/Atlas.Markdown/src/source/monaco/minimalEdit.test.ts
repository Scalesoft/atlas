import { expect, it } from 'vitest'
import { minimalEdit } from './minimalEdit'

it('replaces only what changed between the common start and end', () => {
  expect(minimalEdit('abc', 'abc')).toBeUndefined()
  expect(minimalEdit('A --> B\nB --> C', 'A --> B\nB --> D')).toEqual({ start: 14, end: 15, text: 'D' })
  expect(minimalEdit('aaa', 'aaaa')).toEqual({ start: 3, end: 3, text: 'a' })
  expect(minimalEdit('abc', '')).toEqual({ start: 0, end: 3, text: '' })
})
