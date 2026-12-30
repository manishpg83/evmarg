import { expect, test } from 'vitest';
import { phoneLink, webLink } from './contact.ts';

test.each([
  ['1800 000 0001', 'tel:18000000001'],
  ['+91 79-0000 0001', 'tel:+917900000001'],
  ['(079) 0000.0001', 'tel:07900000001'],
  [' 1912 ', 'tel:1912'],
  ['1912\n', 'tel:1912'],
  ['1800\u00a0000 0001', 'tel:18000000001'],
  // The 0 in brackets is dialled only inside the country (api-contract.yaml 1.0.1).
  ['+91 (0)79 1234 5678', 'tel:+917912345678'],
  ['+91 ( 0 ) 79 1234 5678', 'tel:+917912345678'],
  ['+91 (079) 1234 5678', 'tel:+917912345678'],
  ['+91 079 1234 5678', 'tel:+917912345678'],
  ['+44 (0)20 0000 0000', 'tel:+442000000000'],
  ['(0)79 1234 5678', 'tel:07912345678'],
  ['079-1234 5678', 'tel:07912345678'],
  ['910 1234', 'tel:9101234'],
])('%s is a phone number', (printed, href) => {
  expect(phoneLink(printed)).toBe(href);
});

test.each([
  '',
  '12',
  '1800 000 0001 / 1800 000 0002',
  '1912 / 1800 000 0001',
  '1912\n1800',
  '1912\r\n1800',
  '1912\u20281800',
  '1912\t1800',
  '+(0)12',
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
  // Only the "/" of a bare name may go. Elsewhere it can lead to another page.
  ['https://n1.example/ev/', 'https://n1.example/ev/', 'n1.example/ev/'],
  ['https://n1.example/?q=x/', 'https://n1.example/?q=x/', 'n1.example/?q=x/'],
  ['https://n1.example/#/', 'https://n1.example/#/', 'n1.example/#/'],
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
