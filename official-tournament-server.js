
'use strict';

const { randomUUID } = require('node:crypto');

// ============================================
// GOMOKU OFFICIAL CHAMPIONSHIPS
// PHASE 2 - ADMIN MANAGEMENT
// ============================================

const FORMATS = [
  'Group stage + knockout',
  'Single elimination',
  'Double elimination',
  'Round robin',
  'Manual scheduling'
];

const TRANSITIONS = {
  publish: {
    from: ['draft'],
    to: 'published'
  },

  open: {
    from: ['published', 'registration_closed'],
    to: 'registration_open'
  },

  close: {
    from: ['registration_open'],
    to: 'registration_closed'
  },

  start: {
    from: ['registration_closed'],
    to: 'in_progress'
  },

  finish: {
    from: ['in_progress'],
    to: 'finished'
  },

  cancel: {
    from: [
      'draft',
      'published',
      'registration_open',
      'registration_closed',
      'in_progress'
    ],
    to: 'cancelled'
  }
};

function integer(value, min, max) {
  return Number.isSafeInteger(value) &&
    value >= min &&
    value <= max;
}

function validId(id) {
  return typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

// ============================================
// VALIDATE CHAMPIONSHIP SETTINGS
// ============================================

function validSettings(d) {

  const r = d?.rules;

  return Boolean(
    d &&
    typeof d.name === 'string' &&
    d.name.trim() &&
    d.name.length <= 100 &&

    integer(d.capacity, 2, 2147483647) &&

    typeof d.start === 'string' &&
    Number.isFinite(Date.parse(d.start)) &&
    Date.parse(d.start) > Date.now() &&

    FORMATS.includes(d.format) &&

    r &&
    integer(r.level, 0, 5) &&

    (
      r.points === null ||
      integer(r.points, 0, 100000000)
    ) &&

    ['approval', 'codes', 'notify'].every(
      key => typeof r[key] === 'boolean'
    ) &&

    integer(r.wins, 1, 100) &&
    integer(r.seconds, 1, 86400) &&
    integer(r.absence, 0, 10080) &&

    typeof r.extra === 'string' &&
    r.extra.length <= 10000
  );
}

// ============================================
// OFFICIAL CHAMPIONSHIP MODULE
// ============================================

module.exports = ({ pool }) => ({

  // ==========================================
  // INITIALIZE DATABASE
  // ==========================================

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

    // Preserve existing championships.

    await pool.query(`
      ALTER TABLE gomoku_official_championships
      ADD COLUMN IF NOT EXISTS
      status TEXT NOT NULL DEFAULT 'draft'
    `);

    await pool.query(`
      ALTER TABLE gomoku_official_championships
      ADD COLUMN IF NOT EXISTS
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS
      gomoku_official_status_idx
      ON gomoku_official_championships(status)
    `);

    console.log(
      'Official Championship database ready.'
    );
  },

  // ==========================================
  // CHAMPIONSHIPS ELIGIBLE FOR FUTURE CODES
  // ==========================================

  async getCodeEnabledChampionships() {

    const { rows } = await pool.query(`
      SELECT
        id,
        name,
        capacity,
        starts_at,
        rules
      FROM gomoku_official_championships
      WHERE status = 'registration_open'
        AND rules->'codes' = 'true'::jsonb
        AND starts_at > NOW()
    `);

    return rows;
  },

  // ==========================================
  // REGISTER ADMIN SOCKET EVENTS
  // ==========================================

  register(socket) {

    const handle = (event, fn) => {

      socket.on(event, async (data, ack) => {

        if (typeof ack !== 'function') {
          return;
        }

        if (!socket.isAdmin) {

          return ack({
            success: false,
            message: 'Admin access required.'
          });

        }

        try {

          await fn(data, ack);

        } catch (error) {

          console.error(
            event,
            error.message
          );

          ack({
            success: false,
            message: 'Unable to complete request.'
          });

        }
      });
    };

    // ========================================
    // LIST CHAMPIONSHIPS
    // ========================================

    handle('officialAdminList', async (_, ack) => {

      const { rows } = await pool.query(`
        SELECT
          id,
          name,
          capacity,
          starts_at,
          format,
          rules,
          status,
          created_at,
          updated_at
        FROM gomoku_official_championships
        ORDER BY created_at DESC
        LIMIT 200
      `);

      ack({
        success: true,
        items: rows
      });
    });

    // ========================================
    // VIEW CHAMPIONSHIP DETAILS
    // ========================================

    handle('officialAdminDetails', async (d, ack) => {

      if (!validId(d?.id)) {

        return ack({
          success: false,
          message: 'Invalid championship ID.'
        });

      }

      const { rows } = await pool.query(`
        SELECT *
        FROM gomoku_official_championships
        WHERE id = $1
      `, [d.id]);

      if (!rows.length) {

        return ack({
          success: false,
          message: 'Championship not found.'
        });

      }

      ack({
        success: true,
        item: rows[0]
      });
    });

    // ========================================
    // CREATE CHAMPIONSHIP
    // ========================================

    handle('officialAdminCreate', async (d, ack) => {

      if (!validSettings(d)) {

        return ack({
          success: false,
          message:
            'Invalid settings. Check championship rules.'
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
          rules,
          status
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6::jsonb, 'draft'
        )
      `, [
        id,
        d.name.trim(),
        d.capacity,
        d.start,
        d.format,
        JSON.stringify(d.rules)
      ]);

      ack({
        success: true,
        id,
        message: 'Championship draft saved.'
      });
    });

    // ========================================
    // EDIT CHAMPIONSHIP
    // ========================================

    handle('officialAdminUpdate', async (d, ack) => {

      if (
        !validId(d?.id) ||
        !validSettings(d)
      ) {

        return ack({
          success: false,
          message: 'Invalid championship settings.'
        });

      }

      const result = await pool.query(`
        UPDATE gomoku_official_championships
        SET
          name = $2,
          capacity = $3,
          starts_at = $4,
          format = $5,
          rules = $6::jsonb,
          updated_at = NOW()
        WHERE id = $1
          AND status IN ('draft', 'published')
        RETURNING id
      `, [
        d.id,
        d.name.trim(),
        d.capacity,
        d.start,
        d.format,
        JSON.stringify(d.rules)
      ]);

      if (!result.rowCount) {

        return ack({
          success: false,
          message:
            'Championship cannot be edited in its current status.'
        });

      }

      ack({
        success: true,
        message: 'Championship updated.'
      });
    });

    // ========================================
    // CHAMPIONSHIP STATUS MANAGEMENT
    // ========================================

    handle('officialAdminAction', async (d, ack) => {

      if (
        !validId(d?.id) ||
        typeof d.action !== 'string' ||
        !Object.hasOwn(TRANSITIONS, d.action)
      ) {

        return ack({
          success: false,
          message: 'Invalid championship action.'
        });

      }

      const transition = TRANSITIONS[d.action];

      // Match engine is not connected yet.

      if (
        d.action === 'start' ||
        d.action === 'finish'
      ) {

        return ack({
          success: false,
          message:
            'Championship match engine is not connected yet.'
        });

      }

      const futureRequired = [
        'publish',
        'open'
      ].includes(d.action);

      const result = await pool.query(`
        UPDATE gomoku_official_championships
        SET
          status = $2,
          updated_at = NOW()
        WHERE id = $1
          AND status = ANY($3::text[])
          AND (
            NOT $4::boolean
            OR starts_at > NOW()
          )
        RETURNING id, name, status
      `, [
        d.id,
        transition.to,
        transition.from,
        futureRequired
      ]);

      if (!result.rowCount) {

        return ack({
          success: false,
          message:
            'Action not allowed in the current status or date.'
        });

      }

      ack({
        success: true,
        item: result.rows[0],
        message:
          `Championship status: ${transition.to}`
      });
    });

    // ========================================
    // DELETE DRAFT CHAMPIONSHIP
    // ========================================

    handle('officialAdminDelete', async (d, ack) => {

      if (!validId(d?.id)) {

        return ack({
          success: false,
          message: 'Invalid championship ID.'
        });

      }

      const result = await pool.query(`
        DELETE FROM gomoku_official_championships
        WHERE id = $1
          AND status IN ('draft', 'cancelled')
        RETURNING id
      `, [d.id]);

      if (!result.rowCount) {
        return ack({
          success: false,
          message:
            'Only draft or cancelled championships can be deleted.'
        });
      }

      ack({
        success: true,
        message: 'Championship permanently deleted.'
      });

    });

  }
});

// ============================================
// END OFFICIAL CHAMPIONSHIP MODULE
// ============================================
