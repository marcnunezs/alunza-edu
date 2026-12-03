# Evidencia de los 108 escenarios en local

Cada marca corresponde a una comprobación vinculada al escenario en la matriz IMP-07. HTTP y las unitarias exigen que coincidan el archivo y el nombre de la aserción. Chrome exige el identificador del caso y su archivo. En SQL se verifica el archivo pgTAP que contiene la aserción o el archivo y el selector del caso Jest ejecutado contra pgvector real. Los ensayos del ejecutor y de Azure tienen sus propios comprobantes.

✓ indica aprobación observada. F indica fallo observado. El punto indica falta de coincidencia en un recibo. Ext identifica las pruebas de adaptadores de despliegue de la matriz histórica. El guion indica que la matriz carece de una comprobación de ese tipo. Los espacios separan comprobaciones de la matriz. Cuando hay varias corridas de una superficie, las flechas muestran, en el orden de los recibos al pie, qué ocurrió con la misma comprobación en cada corrida.

La última columna identifica la ejecución del caso reforzado de diciembre. El anexo funcional describe sus aserciones, incluida la comprobación adicional del registro seguro de la cuenta deshabilitada.

| Escenario     | HTTP              | Chrome                          | SQL | Unitarias   | Caso reforzado  |
| ------------- | ----------------- | ------------------------------- | --- | ----------- | --------------- |
| ALZ-HU-001-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-001-E2 | —                 | ✓→✓→✓→·→✓→✓→·→· ✓→✓→✓→·→✓→✓→·→· | —   | —           | —               |
| ALZ-HU-001-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-001-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | ✓→✓→✓           |
| ALZ-HU-002-E1 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-002-E2 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-002-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-002-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-003-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-003-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-003-E3 | ✓→✓→✓             | —                               | —   | —           | —               |
| ALZ-HU-003-E4 | ✓→✓→✓ ✓→✓→✓ ✓→✓→✓ | —                               | —   | —           | —               |
| ALZ-HU-004-E1 | ✓→✓→✓             | —                               | —   | —           | —               |
| ALZ-HU-004-E2 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | ✓           | —               |
| ALZ-HU-004-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-004-E4 | ✓→✓→✓             | —                               | —   | ✓           | —               |
| ALZ-HU-005-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-005-E2 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | ✓           | —               |
| ALZ-HU-005-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | ✓   | —           | ✓→✓→✓           |
| ALZ-HU-005-E4 | ✓→✓→✓ ✓→✓→✓ ✓→✓→✓ | —                               | —   | —           | —               |
| ALZ-HU-006-E1 | ✓→✓→✓             | —                               | ✓ ✓ | ✓           | —               |
| ALZ-HU-006-E2 | ✓→✓→✓             | —                               | —   | ✓           | ✓→✓→✓           |
| ALZ-HU-006-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | ✓   | —           | —               |
| ALZ-HU-006-E4 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-007-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→· ✓→✓→✓→·→✓→✓→·→· | —   | —           | —               |
| ALZ-HU-007-E2 | ✓→✓→✓             | —                               | —   | —           | —               |
| ALZ-HU-007-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-007-E4 | —                 | —                               | ✓   | —           | ✓→✓→✓→·→✓→✓→·→· |
| ALZ-HU-008-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-008-E2 | —                 | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | —               |
| ALZ-HU-008-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-008-E4 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-009-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | ✓   | Ext Ext     | —               |
| ALZ-HU-009-E2 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-009-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-009-E4 | ✓→✓→✓             | —                               | ✓   | Ext Ext Ext | —               |
| ALZ-HU-010-E1 | ✓→✓→✓ F→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | ✓ ✓ | ✓ Ext       | —               |
| ALZ-HU-010-E2 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | ✓   | ✓ Ext       | —               |
| ALZ-HU-010-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-010-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-011-E1 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-011-E2 | ✓→✓→✓             | —                               | —   | ✓ Ext       | ✓→✓→✓           |
| ALZ-HU-011-E3 | ✓→✓→✓             | —                               | —   | —           | ✓→✓→✓           |
| ALZ-HU-011-E4 | ✓→✓→✓             | —                               | —   | ✓           | —               |
| ALZ-HU-012-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | —               |
| ALZ-HU-012-E2 | F→✓→✓             | —                               | —   | ✓ ✓         | —               |
| ALZ-HU-012-E3 | F→✓→✓             | —                               | ✓   | —           | —               |
| ALZ-HU-012-E4 | —                 | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | —               |
| ALZ-HU-013-E1 | F→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | —               |
| ALZ-HU-013-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓ ✓         | —               |
| ALZ-HU-013-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | ✓   | —           | —               |
| ALZ-HU-013-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | —               |
| ALZ-HU-014-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-014-E2 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-014-E3 | ✓→✓→✓             | —                               | —   | —           | —               |
| ALZ-HU-014-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-015-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-015-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-015-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-015-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-016-E1 | ✓→✓→✓ ✓→✓→✓       | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-016-E2 | ✓→✓→✓             | ✓→·→✓→·→✓→✓→·→· ✓→·→✓→·→✓→✓→·→· | —   | —           | —               |
| ALZ-HU-016-E3 | ✓→✓→✓             | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-016-E4 | ✓→✓→✓             | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-017-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-017-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-017-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-017-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-018-E1 | ✓→✓→✓             | F→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-018-E2 | ✓→✓→✓ ✓→✓→✓       | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-018-E3 | ✓→✓→✓ ✓→✓→✓       | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-018-E4 | ✓→✓→✓             | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-019-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-019-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-019-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-019-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-020-E1 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | ✓→✓→✓           |
| ALZ-HU-020-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-020-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-020-E4 | ✓→✓→✓ ✓→✓→✓       | —                               | ✓   | —           | ✓→✓→✓           |
| ALZ-HU-021-E1 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-021-E2 | ✓→✓→✓ ✓→✓→✓ ✓→✓→✓ | —                               | —   | —           | ✓→✓→✓           |
| ALZ-HU-021-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-021-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-022-E1 | ✓→✓→✓ ✓→✓→✓ ✓→✓→✓ | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-022-E2 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-022-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | ✓ ✓ | —           | —               |
| ALZ-HU-022-E4 | ✓→✓→✓             | —                               | —   | —           | —               |
| ALZ-HU-023-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-023-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | ✓   | —           | —               |
| ALZ-HU-023-E3 | ✓→✓→✓ ✓→✓→✓       | —                               | —   | —           | —               |
| ALZ-HU-023-E4 | ✓→✓→✓             | —                               | ✓ ✓ | —           | —               |
| ALZ-HU-024-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-024-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-024-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-024-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-025-E1 | ✓→✓→✓             | —                               | ✓ ✓ | ✓           | ✓               |
| ALZ-HU-025-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓ ✓         | —               |
| ALZ-HU-025-E3 | ✓→✓→✓ ✓→✓→✓       | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-025-E4 | ✓→✓→✓ ✓→✓→✓       | —                               | ✓   | —           | ✓→✓→✓           |
| ALZ-HU-026-E1 | ✓→✓→✓ ✓→✓→✓       | F→·→✓→·→✓→✓→·→· ✓→·→✓→·→✓→✓→·→· | —   | —           | —               |
| ALZ-HU-026-E2 | ✓→✓→✓ ✓→✓→✓       | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-026-E3 | ✓→✓→✓ ✓→✓→✓       | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-026-E4 | ✓→✓→✓             | ✓→·→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-027-E1 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-027-E2 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |
| ALZ-HU-027-E3 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | ✓           | —               |
| ALZ-HU-027-E4 | ✓→✓→✓             | ✓→✓→✓→·→✓→✓→·→·                 | —   | —           | —               |

108 de los 108 escenarios tienen al menos una comprobación aprobada en estos recibos. 6 registraron algún fallo. En 0 escenarios la observación más reciente disponible de al menos una comprobación sigue siendo un fallo. De 276 referencias a comprobaciones del perfil local, 0 carecen de un resultado en los recibos seleccionados. Un mismo caso puede servir a más de un escenario.

## Recibos utilizados

| Superficie        | Archivo                               | SHA-256                                                          | Huella de fuentes, SQL o corrida                                 |
| ----------------- | ------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| HTTP 1            | 20261202-u1-http-cases.json           | 9d480499973640d297130ded05a682f6b72948d289a36c8cf9954cc69b863383 | a5ab2321e0d6ca6b859ac90f8c7df4543e3e80d95192ed63402181a7d695d842 |
| HTTP 2            | 20261202-v4-http-cases.json           | 522353c0f1cbe79a9c01793394a25676c64e824d288a65f0236f68bed9ffaf39 | 79f3f869ab4a7bd51c6ec546eec7d89339109320d639040ec942769e501c71ef |
| HTTP 3            | 20261202-v8-http-cases.json           | 3ddbc13b60ccf1cfb3266c7648a6fbf63e31ca6da42c3e62d78100156602c236 | 4433dbd51161d1f1e57622e7e65244b20fc235ff3650af0327d89e4ee62fbd48 |
| Chrome 1          | 20261202-u2-cypress-full.json         | 21a7af453727b24b7ff02e3da05bd2ca3531a7378fdb13f487792afeed019c9c | Versión documentada en el anexo funcional                        |
| Chrome 2          | 20261202-u2-cypress-roles.json        | 920e42f415dc97c79248d1e6f2613693fd6b2eb1a84cc799ed3ef95b2ae4b2b3 | 65bf5f7ada4a5f8acc4cafc7bb2ca5222de4f16b32dba8aba80642f677701bce |
| Chrome 3          | 20261202-v5-cypress-full.json         | 7c0375a866e4c759de921a949bc058962b0d065f41d22111c9d868f1cac6a49a | Versión documentada en el anexo funcional                        |
| Chrome 4          | 20261202-v6-cypress-audit-export.json | 8ac9e140a8b4ac22848432ca7e8ee6188aa2b16ab86dfbed6a2c9df4589f559e | Versión documentada en el anexo funcional                        |
| Chrome 5          | 20261202-v6-cypress-full-final.json   | 95ddf026166de825af1c21c503a9d8046e885d6c221214b1688541abbdf912cd | Versión documentada en el anexo funcional                        |
| Chrome 6          | 20261202-v8-cypress-full.json         | 45e29b6c523d27b9612d04cb7d13a8ba4c7405000ed343d581339a9f5ae83641 | Versión documentada en el anexo funcional                        |
| Chrome 7          | 20261202-v8-csv-confirm-01-cases.json | 5a3eb8fd856f25d1a9440839923526b2eeac943f1eaf96cdcbc9b4a063398618 | Versión documentada en el anexo funcional                        |
| Chrome 8          | 20261202-v8-csv-confirm-02-cases.json | 1bd8e79a214f35c619005fa35f6b7c0212a775f857bbc49fe49f39c5eebc8a6c | Versión documentada en el anexo funcional                        |
| Unitarias         | unit-scenarios.json                   | b4144898a8884edcd767f71aa7e6fdc48ccd2c47aa80b18fde24e31a37a8762b | 4309e5170d80d7bd17ed8c02537fefb32f602924e83f23c6984a934f41b45588 |
| pgTAP             | 20261202-v8-pgtap.json                | bc4b8ed56f0b03608836458d04f2ff73a7eb502bf12b6296138d35833c9dd40d | b5dc32ca5480d89d15f15e3f40a78f73c55b00f5df846eeb22fdf1525fe0cb12 |
| Jest con pgvector | pgvector-27-casos.json                | cf9b8422bd37de8cf00b4662ad445f6c1c981201e59a6e4f7fc6f951949886fe | 143c4ba189672e68feec86df23923511b4e1c955d26269143f51d6585386ad75 |
| Salida pgTAP      | 20261202-v8-pgtap.log                 | ae28bb864167e46bf1a1117b884e60aa1181fd64b006d73cf72aa73dc8f3ac50 | 4d186b7e-7c2e-4989-95f2-7f7235e7557e                             |

[Aserciones reforzadas y recorridos](cierre-local-verificacion-funcional.md) · [Matriz de origen](IMP-07-coverage-matrix.json) · [Acta de la entrega](entrega-local-2026-12-02.md).
