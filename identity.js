"use strict";

// The public alias never replaces the primary ID used by sessions, games or friendships.
const OWNER_ID = "AQ-0B4A5585";
const OWNER_NAME = "svqpro";
const OWNER_ALIAS = "AQ-SVQPRO";

function canUseName(name, accountId) {
  // Block the entire reserved name anywhere, including common separator/diacritic disguises.
  const key = String(name).normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[\s._-]+/gu, "");
  return !key.includes(OWNER_NAME) || accountId === OWNER_ID;
}

function resolvePublicId(value) {
  const id = String(value).trim().toUpperCase();
  return id === OWNER_ALIAS ? OWNER_ID : id;
}

function publicIdFor(id) {
  return id === OWNER_ID ? OWNER_ALIAS : id;
}

function withPublicId(profile) {
  return profile ? { ...profile, publicId: publicIdFor(profile.id) } : null;
}

module.exports = { canUseName, resolvePublicId, publicIdFor, withPublicId };
