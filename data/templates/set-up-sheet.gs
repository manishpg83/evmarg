/**
 * Makes the station sheet in an empty Google Sheet: the tabs, the lists of fixed choices, the date
 * columns and the protected review columns. See README.md in this folder.
 *
 * It can use only the sheet that it is in, and it sends nothing anywhere.
 *
 * @OnlyCurrentDoc
 */

var ROWS = 1000;

// The import accepts exactly these names. api/src/import/columns.ts holds the same list.
var COLUMNS = [
  'station_id',
  'state',
  'area',
  'name',
  'address',
  'pin_code',
  'latitude',
  'longitude',
  'accuracy_m',
  'road',
  'direction',
  'towards',
  'network',
  'operator',
  'connector_1_type',
  'connector_1_quantity',
  'connector_1_power_kw',
  'connector_2_type',
  'connector_2_quantity',
  'connector_2_power_kw',
  'connector_3_type',
  'connector_3_quantity',
  'connector_3_power_kw',
  'connector_4_type',
  'connector_4_quantity',
  'connector_4_power_kw',
  'connector_5_type',
  'connector_5_quantity',
  'connector_5_power_kw',
  'connector_6_type',
  'connector_6_quantity',
  'connector_6_power_kw',
  'charging_points',
  'status',
  'access',
  'opening_hours',
  'price',
  'price_seen_on',
  'printed_number',
  'vehicles_served',
  'how_checked',
  'checked_on',
  'collector',
  'reviewer',
  'reviewed_on',
  'source',
  'licence',
  'permission_ref',
  'evidence_ref',
  'finding_note',
  'duplicate_of',
  'separate_from',
];

// Add an area, a network or a person's code at the end of its column in the Lists tab.
var LISTS = {
  state: ['Gujarat'],
  area: ['Ahmedabad and Gandhinagar', 'Ahmedabad to Karjan highway'],
  direction: ['towards', 'both', 'not known'],
  network: ['Network not known'],
  connector_type: [
    'CCS2',
    'Type 2',
    'CHAdeMO',
    'Bharat DC-001 (GB/T)',
    'Bharat AC-001 (IEC 60309)',
    'LECCS',
    'Type 6',
    '3-pin socket',
    'Other',
  ],
  status: ['Operational', 'Out of service', 'Unknown', 'Removed'],
  access: ['Open to all', 'Customers only', 'Paid entry', 'Private'],
  vehicles_served: ['Cars', 'Two- and three-wheelers only'],
  how_checked: ['In person', 'By the operator'],
  staff_code: [],
  source: ['Own check', 'Operator permission'],
  seen_where: ['Charger or sign, with a photo', 'From the network in writing'],
};

// Kept once for each network. A maintainer enters these with the network command, not the import.
var CONTACT_COLUMNS = ['network', 'phone', 'website', 'seen_where', 'seen_on', 'evidence_ref'];

var DATE_COLUMNS = ['price_seen_on', 'checked_on', 'reviewed_on', 'seen_on'];
var REVIEW_COLUMNS = ['reviewer', 'reviewed_on', 'duplicate_of', 'separate_from'];

/**
 * Run this once, in a new, empty sheet. The names of the other functions end in _, so that Google does
 * not offer them beside the Run button.
 */
function setUpSheet() {
  var file = SpreadsheetApp.getActiveSpreadsheet();
  ['Stations', 'Lists', 'Network contacts'].forEach(function (name) {
    if (file.getSheetByName(name)) {
      throw new Error(
        'There is already a tab "' +
          name +
          '", so nothing was changed now. If an earlier run stopped halfway, that sheet is not ' +
          'complete: do not use it. Start again in a new, empty Google Sheet.',
      );
    }
  });
  // Without this, a sheet with United States settings reads 05/12/2026 as 12 May.
  file.setSpreadsheetLocale('en_IN');
  file.setSpreadsheetTimeZone('Asia/Kolkata');

  var lists = file.insertSheet('Lists');
  var names = Object.keys(LISTS);
  fitSize_(lists, names.length);
  lists.getRange(1, 1, ROWS, names.length).setNumberFormat('@');
  names.forEach(function (name, index) {
    [name].concat(LISTS[name]).forEach(function (value, row) {
      lists.getRange(row + 1, index + 1).setValue(value);
    });
  });
  lists.setFrozenRows(1);
  onlyMe_(lists.protect().setDescription('Lists'));

  fillTab_(file, lists, names, 'Stations', COLUMNS);
  fillTab_(file, lists, names, 'Network contacts', CONTACT_COLUMNS);
}

/** The list for a column, or null when anything may be typed. */
function listFor_(column) {
  if (/^connector_[1-6]_type$/.test(column)) return 'connector_type';
  if (column === 'collector' || column === 'reviewer') return 'staff_code';
  return Object.prototype.hasOwnProperty.call(LISTS, column) ? column : null;
}

function fillTab_(file, lists, names, tabName, columns) {
  var tab = file.insertSheet(tabName);
  fitSize_(tab, columns.length);
  // As plain text, so that the sheet does not change an ID, a PIN code or a position.
  tab.getRange(1, 1, ROWS, columns.length).setNumberFormat('@');
  tab.getRange(1, 1, 1, columns.length).setValues([columns]);
  tab.setFrozenRows(1);
  columns.forEach(function (column, index) {
    var cells = tab.getRange(2, index + 1, ROWS - 1, 1);
    var rule = SpreadsheetApp.newDataValidation().setAllowInvalid(false);
    var list = listFor_(column);
    if (list) {
      var choices = lists.getRange(2, names.indexOf(list) + 1, ROWS - 1, 1);
      cells.setDataValidation(rule.requireValueInRange(choices, true).build());
    } else if (DATE_COLUMNS.indexOf(column) >= 0) {
      cells.setNumberFormat('yyyy-mm-dd');
      cells.setDataValidation(rule.requireDate().build());
    }
    if (REVIEW_COLUMNS.indexOf(column) >= 0) {
      // Such as "AS2:AS": to the end of the column, for rows that are added later.
      var letters = tab
        .getRange(1, index + 1)
        .getA1Notation()
        .replace('1', '');
      var all = tab.getRange(letters + '2:' + letters);
      onlyMe_(all.protect().setDescription('Only reviewers: ' + column));
    }
  });
  onlyMe_(tab.getRange(1, 1, 1, columns.length).protect().setDescription('Column names'));
}

/** Exactly as large as needed, so that no row below is without the rules. */
function fitSize_(tab, columns) {
  if (tab.getMaxRows() < ROWS) tab.insertRowsAfter(tab.getMaxRows(), ROWS - tab.getMaxRows());
  if (tab.getMaxRows() > ROWS) tab.deleteRows(ROWS + 1, tab.getMaxRows() - ROWS);
  var have = tab.getMaxColumns();
  if (have < columns) tab.insertColumnsAfter(have, columns - have);
  if (have > columns) tab.deleteColumns(columns + 1, have - columns);
}

function onlyMe_(protection) {
  protection.removeEditors(protection.getEditors());
  if (protection.canDomainEdit()) protection.setDomainEdit(false);
}
