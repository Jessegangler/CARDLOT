"""The front desk of a server that holds several businesses (#443, docs/ONLINE.md).

Each business runs as a CARDLOT of its own, with its own folder, database, files, backups and background jobs. The
front desk stands before them: it keeps the list of businesses, makes a new one in one step, opens and closes them,
and passes what a browser asks on to the right one. It holds no cards and no books.

* ``businesses.py``  the list, and making a new business
* ``server.py``      opens and closes a business on the server, and talks to it
* ``app.py``         what runs all day: passes requests on
* ``__main__.py``    the commands, ``cardlot-desk`` on the server

On a PC with one CARDLOT none of this runs.
"""
