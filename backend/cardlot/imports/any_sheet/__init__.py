"""Reads anyone's inventory sheet (#433): any headings, any order. It only reads; nothing here saves a card.

files.py     the uploaded bytes -> its sheets, as rows
values.py    one cell -> money, a date, a count or text
fields.py    the CARDLOT fields a column can be, and the headings people use for them
known_exports.py  the headings of the exports we know
tables.py    a sheet -> its heading row and the rows under it
matching.py  each column -> a field, how sure, and why
drafts.py    each row -> a card that is ready to add, or a problem in plain words
statuses.py  their words for listed, sold or in the safe
preview.py   all of it together
"""
