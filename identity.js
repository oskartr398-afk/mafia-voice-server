"use strict";

// The public alias never replaces the primary ID used by sessions, games or friendships.
const OWNER_ID = "AQ-0B4A5585";
const OWNER_NAME = "svqpro";
const OWNER_ALIAS = "AQ-SVQPRO";

function canUseName(name, accountId) {
  const key = String(name).normalize("NFKC").trim().toLowerCase();
  return (key !== OWNER_NAME && key !== OWNER_ALIAS.toLowerCase()) || accountId === OWNER_ID;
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
