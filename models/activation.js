import database from "infra/database";
import email from "infra/email.js";
import { ForbiddenError, NotFoundError } from "infra/errors";
import { webserver } from "infra/webserver";
import { user } from "./user";
import { authorization } from "./authorization";

const EXPIRATION_IN_MILLISECONDS = 1000 * 60 * 15; // 15 minutes

async function create(userId) {
  const expiresAt = new Date(Date.now() + EXPIRATION_IN_MILLISECONDS);

  const newToken = await runInsertQuery(userId, expiresAt);
  return newToken;

  async function runInsertQuery(userId, expiresAt) {
    const results = await database.query({
      text: `
      INSERT INTO 
        user_activation_tokens (user_id, expires_at)
      VALUES ($1, $2)
      RETURNING *;
    `,
      values: [userId, expiresAt],
    });

    return results.rows[0];
  }
}

async function findOneValidById(tokenId) {
  const token = await runSelectQuery(tokenId);
  return token;

  async function runSelectQuery(tokenId) {
    const results = await database.query({
      text: `
      SELECT 
        *
      FROM 
        user_activation_tokens
      WHERE 
        id = $1
        AND used_at IS NULL
        AND expires_at > NOW()
      LIMIT 1;
    `,
      values: [tokenId],
    });

    if (results.rowCount === 0) {
      throw new NotFoundError({
        message:
          "O token de ativação utilizado não foi encontrado no sistema ou expirou.",
        action: "Faça um novo cadastro",
      });
    }

    return results.rows[0];
  }
}

async function markTokenAsUsed(token) {
  const usedToken = await runUpdateQuery(token.id);
  return usedToken;

  async function runUpdateQuery(tokenId) {
    const results = await database.query({
      text: `
      UPDATE 
        user_activation_tokens
      SET 
        used_at = timezone('utc', now()),
        updated_at = timezone('utc', now())
      WHERE 
        id = $1
      RETURNING *;
    `,
      values: [tokenId],
    });

    return results.rows[0];
  }
}

async function activateUserByUserId(userId) {
  const userToActivate = await user.findOneById(userId);

  if (!authorization.can(userToActivate, "read:activation_token")) {
    throw new ForbiddenError({
      message: "Você não pode mais utilizar tokens de ativação.",
      action: "Entre em contato com o suporte.",
    });
  }

  const activatedUser = await user.setFeatures(userId, [
    "create:session",
    "read:session",
  ]);

  return activatedUser;
}

async function sendEmailToUser(user, activationToken) {
  await email.send({
    from: "Ignews <contato@ignews.com.br>",
    to: user.email,
    subject: "Ative seu cadastro no Ignews!",
    text: `${user.username}, clique no link abaixo para ativar seu cadastro no Ignews:

${webserver.origin}/cadastro/ativar/${activationToken.id}

Atenciosamente, 
Equipe Ignews`,
  });
}

export const activation = {
  EXPIRATION_IN_MILLISECONDS,
  findOneValidById,
  create,
  markTokenAsUsed,
  activateUserByUserId,
  sendEmailToUser,
};
