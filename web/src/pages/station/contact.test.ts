import { expect, test } from 'vitest';
import { phoneLink, webLink } from './contact.ts';

test.each([
  ['1800 000 0001', 'tel:18000000001'],
  ['+91 79-0000 0001', 'tel:+917900000001'],
  ['(079) 0000.0001', 'tel:07900000001'],
  [' 1912 ', 'tel:1912'],
])('%s is a phone number', (printed, href) => {
  expect(phoneLink(printed)).toBe(href);
});

test.each([
  '',
  '12',
  '1800 000 0001 / 1800 000 0002',
  '1800 000 0001 ext 5',
  '1800,,,5',
  '*21*1800#',
  '1800 000 0001;phone-context=x',
  '1234567890123456',
  'javascript:alert(1)',
])('"%s" does not become a phone link', (printed) => {
  expect(phoneLink(printed)).toBeNull();
});

test.each([
  ['https://n1.example', 'https://n1.example/', 'n1.example'],
  ['http://n1.example/ev/help?a=1', 'http://n1.example/ev/help?a=1', 'n1.example/ev/help?a=1'],
  ['HTTPS://N1.example/', 'https://n1.example/', 'n1.example'],
])('%s is a web address, shown without its scheme', (address, href, shown) => {
  expect(webLink(address)).toEqual({ href, shown });
});

test.each([
  '',
  'n1.example',
  '//n1.example',
  'javascript:alert(1)',
  ' JavaScript:alert(1)//https://n1.example',
  'data:text/html,<b>x</b>',
  'mailto:a@n1.example',
  'https://n1.example@evil.example',
  'https://',
])('"%s" does not become a web link', (address) => {
  expect(webLink(address)).toBeNull();
});
