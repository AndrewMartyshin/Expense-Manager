# Expense Manager

[![Issues](https://img.shields.io/badge/Issues-D73A4A?logo=github&logoColor=white)](https://github.com/AndrewMartyshin/Expense-Manager/issues)
[![Documentation](https://img.shields.io/badge/Documentation-0969DA?logo=readthedocs&logoColor=white)](#документация)
[![Live Demo](https://img.shields.io/badge/Live_Demo-2EA44F?logo=googlechrome&logoColor=white)](https://expense.topit-projects.ru/)

Expense Manager — веб-приложение для учёта личных расходов. Позволяет создавать профили, распределять транзакции по категориям и вести учёт в разных валютах.

**Рабочий код** хранится в ветке `development`. Здесь собраны актуальные руководства и исходные материалы проекта. [Перейти к коду и setup.sh](https://github.com/AndrewMartyshin/Expense-Manager/tree/development)

## Содержание

- [Возможности](#возможности)
- [Демонстрация](#демонстрация)
- [Технологический стек](#технологический-стек)
- [Быстрый старт](#быстрый-старт)
  - [Требования](#требования)
  - [Установка и запуск](#установка-и-запуск)
  - [Остановка](#остановка)
- [Документация](#документация)

## Возможности

- **Управление транзакциями** — добавление, просмотр, изменение категории и удаление финансовых операций.
- **Категории расходов** — распределение транзакций по категориям.
- **Счета и переводы** — отдельные рублёвые остатки и переводы между счетами. Общий API поддерживает валюты из справочника.
- **Сортировка** — упорядочивание транзакций по выбранным параметрам.
- **Профили** — раздельный учёт расходов для нескольких профилей.

В реестре доступны импорт и экспорт CSV, выбор периода и фильтры. На телефоне настройки профиля и темы открываются кнопкой в шапке. Управление API-токенами доступно на компьютере.

В текущем интерфейсе есть регистрация, вход и выход, обзор с графиками, реестр транзакций, аналитика, светлая и тёмная темы. После входа операции доступны в рамках профиля пользователя. Веб-интерфейс работает с рублями. Общий REST API поддерживает валюты, заведённые в справочнике базы. [Описание API](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/API.md)

## Демонстрация

Откройте демонстрационный сайт по HTTPS. Создайте аккаунт, добавьте доход или расход и проверьте, как операция отображается в обзоре, реестре и аналитике. [Открыть Expense Manager](https://expense.topit-projects.ru/)

## Технологический стек

<p align="center">
  <img src="https://raw.githubusercontent.com/zaborshikov/Expense-Manager-Docs/main/images/tech-stack.svg" width="850" alt="Технологический стек">
</p>

<!-- ## Технологический стек

<p align="center">
  <strong>Backend</strong>
  &emsp;&emsp;&emsp;&emsp;
  <strong>Database</strong>
  &emsp;&emsp;&emsp;
  <strong>Infrastructure</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Go-00ADD8?style=flat-square&logo=go&logoColor=white" alt="Go">
  <img src="https://img.shields.io/badge/Gin-008ECF?style=flat-square&logo=gin&logoColor=white" alt="Gin">
  <img src="https://img.shields.io/badge/GORM-2C3E50?style=flat-square&logo=go&logoColor=white" alt="GORM">
  &emsp;&emsp;
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL">
  &emsp;&emsp;
  <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker">
  <img src="https://img.shields.io/badge/Compose-1D63ED?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose">
</p>

## Технологический стек

**Backend**  **Database**        **Infrastructure**

[![Go](https://img.shields.io/badge/Go-00ADD8?style=for-the-badge&logo=go&logoColor=white)](https://go.dev/)
[![Gin](https://img.shields.io/badge/Gin-008ECF?style=for-the-badge&logo=gin&logoColor=white)](https://gin-gonic.com/)
[![GORM](https://img.shields.io/badge/GORM-2C3E50?style=for-the-badge&logo=go&logoColor=white)](https://gorm.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![Docker Compose](https://img.shields.io/badge/Docker_Compose-1D63ED?style=for-the-badge&logo=docker&logoColor=white)](https://docs.docker.com/compose/) -->

## Быстрый старт

> В ветке `development` скрипт `setup.sh` запускается из клона. Следующий сохранённый пример относится к автономному скрипту ветки `release`. Актуальные команды для `development` приведены в подразделах ниже. [Подробная инструкция](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/INSTALLATION.md)

1. Скачайте скрипт `setup.sh`.
2. Откройте терминал в директории со скриптом.
3. Выполните команду.

```bash
bash ./setup.sh
```

4. Откройте http://127.0.0.1:18080 в браузере.

### Требования

Git, запущенный Docker с Compose v2 и Python 3 для автоматической генерации пароля базы при первом запуске. На Windows используйте WSL 2 с интеграцией Docker Desktop.

### Установка и запуск

```bash
git clone --branch development https://github.com/AndrewMartyshin/Expense-Manager.git
cd Expense-Manager
./setup.sh
```

Откройте адрес, который напечатает скрипт. Стандартный адрес для `development` — `http://127.0.0.1:8080`. [Настройки портов и HTTPS](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/INSTALLATION.md#конфигурация)

### Остановка

В каталоге клона выполните `./setup.sh stop`. Для повторного запуска выполните `./setup.sh start`. Данные PostgreSQL остаются в томе.


## Документация

- [Архитектура приложения](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/ARCHITECTURE.md)
- [Документация REST API](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/API.md)
- [Подробная инструкция по установке](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/INSTALLATION.md)
- [Инструкция по фронтенду и деморежиму](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/frontend/README.md)
- [ER-диаграмма PostgreSQL](https://raw.githubusercontent.com/zaborshikov/Expense-Manager-Docs/main/images/expense-manager-er.png)
- [Постановка задачи](https://github.com/zaborshikov/Expense-Manager-Docs/blob/main/case_description.md)