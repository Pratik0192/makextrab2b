CREATE SEQUENCE "EmployeeCode_seq" AS BIGINT START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

SELECT setval(
  '"EmployeeCode_seq"',
  COALESCE(MAX(substring("employeeCode" FROM '^MXT-EMP-([0-9]+)$')::BIGINT), 0) + 1,
  false
)
FROM "Employee";
