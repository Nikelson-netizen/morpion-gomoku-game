
'use strict';

const { randomUUID } = require('node:crypto');

module.exports = ({ pool }) => ({

  async initialize() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS
      gomoku_official_championships (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        capacity INTEGER NOT NULL
          CHECK(capacity >= 2),
        starts_at TIMESTAMPTZ NOT NULL,
        format TEXT NOT NULL,
        rules JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
          DEFAULT NOW()
      )
    `);
  },

  register(socket) {

    const handle = (event, fn) =>
      socket.on(event, async (data, ack) => {

        if (typeof ack !== 'function') return;

        if (!socket.isAdmin) {
          return ack({
            success: false,
            message: 'Admin access required.'
          });
        }

        try {
          await fn(data, ack);
        } catch (err) {
          console.error(event, err.message);

          ack({
            success: false,
            message: 'Unable to complete request.'
          });
        }
      });

    handle('officialAdminList', async (_, ack) => {

      const { rows } = await pool.query(`
        SELECT
          id,
          name,
          capacity,
          starts_at,
          format,
          rules
        FROM gomoku_official_championships
        ORDER BY created_at DESC
        LIMIT 200
      `);

      ack({
        success: true,
        items: rows
      });
    });

    handle('officialAdminCreate', async (d, ack) => {

      const r = d?.rules;

      const integer = (v, min, max) =>
        Number.isSafeInteger(v) &&
        v >= min &&
        v <= max;

      const formats = [
        'Group stage + knockout',
        'Single elimination',
        'Double elimination',
        'Round robin',
        'Manual scheduling'
      ];

      if (
        !d ||
        typeof d.name !== 'string' ||
        !d.name.trim() ||
        d.name.length > 100 ||
        !integer(d.capacity, 2, 2147483647) ||
        typeof d.start !== 'string' ||
        !Number.isFinite(Date.parse(d.start)) ||
        Date.parse(d.start) <= Date.now() ||
        !formats.includes(d.format) ||
        !r ||
        !integer(r.level, 0, 5) ||
        !(
          r.points === null ||
          integer(r.points, 0, 100000000)
        ) ||
        !['approval', 'codes', 'notify'].every(
          k => typeof r[k] === 'boolean'
        ) ||
        !integer(r.wins, 1, 100) ||
        !integer(r.seconds, 1, 86400) ||
        !integer(r.absence, 0, 10080) ||
        typeof r.extra !== 'string' ||
        r.extra.length > 10000
      ) {
        return ack({
          success: false,
          message:
            'Invalid settings. Check name, future start date and rules.'
        });
      }

      const id = randomUUID();

      await pool.query(`
        INSERT INTO gomoku_official_championships (
          id,
          name,
          capacity,
          starts_at,
          format,
          rules
        )
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      `, [
        id,
        d.name.trim(),
        d.capacity,
        d.start,
        d.format,
        JSON.stringify(r)
      ]);

      ack({
        success: true,
        id,
        message:
          'Championship draft saved. Not published.'
      });
    });
  }
});
