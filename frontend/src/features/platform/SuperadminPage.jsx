import { Link } from "react-router-dom";
import { Icon, PageHeader } from "./components/ui";

export default function SuperadminPage() {
  return (
    <section className="sa-home bo-dashboard">
      <title>Inicio SuperAdmin · Berliné</title>
      <PageHeader eyebrow="SuperAdmin" title="Tu plataforma, en un solo lugar.">Administra las universidades de Berliné y el acceso de sus responsables.</PageHeader>
      <section className="bo-hero" aria-labelledby="sa-overview-title">
        <div className="bo-hero-copy"><p className="bo-pill-label">Gestión institucional</p><h2 className="bo-hero__title" id="sa-overview-title">Universidades conectadas a Berliné</h2><p className="bo-hero__desc">Consulta sus datos, revisa su estado y gestiona los administradores de cada institución.</p></div>
        <Link className="bo-btn bo-btn--white" to="/superadmin/universidades">Ver universidades <Icon name="arrow" /></Link>
      </section>
      <h2 className="bo-section-title">Accesos rápidos</h2>
      <div className="bo-tiles">
        <Link className="bo-tile" to="/superadmin/universidades/nueva">
          <div className="bo-tile-copy"><h3>Registrar universidad</h3><p>Incorpora una institución con su nombre y dominio institucional.</p><span className="bo-sr-only">Comenzar registro</span></div><span className="bo-tile__arrow"><Icon name="arrow" /></span>
        </Link>
        <Link className="bo-tile" to="/superadmin/universidades">
          <div className="bo-tile-copy"><h3>Gestionar administradores</h3><p>Selecciona una universidad para consultar sus administradores y gestionar sus cuentas.</p><span className="bo-sr-only">Seleccionar universidad</span></div><span className="bo-tile__arrow"><Icon name="arrow" /></span>
        </Link>
        {/* Cursos de todas las universidades (E2-06). */}
        <Link className="bo-tile" to="/cursos">
          <div className="bo-tile-copy"><h3>Consultar cursos</h3><p>Revisa los cursos de todas las universidades, con su carrera y su estado.</p><span className="bo-sr-only">Ver cursos</span></div><span className="bo-tile__arrow"><Icon name="arrow" /></span>
        </Link>
      </div>
      <p className="bo-note"><Icon name="lock" /> Estás en el espacio de administración de la plataforma. Cada universidad conserva su propia gestión institucional.</p>
    </section>
  );
}
