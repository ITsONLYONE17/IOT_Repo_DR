import { query } from "./connection.js";

async function getAllCourses(parameters = {}) {
    let selectSql = `SELECT
            p.potval
        FROM PA3 p`;

    const whereStatements = [];
    const orderByStatements = [];
    const queryParameters = [];

    if (typeof parameters.gimm !== 'undefined' && parseInt(parameters.gimm, 10) === 0) {
        whereStatements.push("m.abbreviation != 'GIMM'");
    }

    if (typeof parameters.instructor === 'string' && parameters.instructor.length > 0) {
        whereStatements.push("CONCAT(f.first_name, ' ', f.last_name) LIKE ?");
        queryParameters.push('%' + parameters.instructor + '%');
    }

    if (typeof parameters.level !== 'undefined' && parseInt(parameters.level, 10) !== 0) {
        const classLevel = parseInt(parameters.level, 10);
        if (Number.isInteger(classLevel)) {
            whereStatements.push('c.number BETWEEN ? AND ?');
            queryParameters.push(classLevel, classLevel + 99);
        }
    }

    if (parameters.sort === 'ASC') {
        orderByStatements.push('c.number ASC');
    } else if (parameters.sort === 'DESC') {
        orderByStatements.push('c.number DESC');
    }

    if (whereStatements.length > 0) {
        selectSql += ' WHERE ' + whereStatements.join(' AND ');
    }

    if (orderByStatements.length > 0) {
        selectSql += ' ORDER BY ' + orderByStatements.join(', ');
    }

    const limit = Number(parameters.limit);
    if (Number.isInteger(limit) && limit >= 1 && limit <= 5) {
        selectSql += ' LIMIT ' + limit;
    }

    return await query(selectSql, queryParameters);
}

export { getAllCourses };