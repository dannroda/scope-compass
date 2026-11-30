@tool
extends EditorExportPlugin
## Deja el addon fuera de los exports: es solo del editor (el dock, el depurador) y en el juego sería código muerto.
## Saca sus íconos y su traducción. Los scripts no los ve: el exportador de GDScript de Godot los compila y los saltea
## antes que cualquier plugin, y un plugin no puede cambiar los filtros del preset. Para eso avisa en cada export
## cuyo preset no los excluye, con el filtro a poner.

const I18n := preload("i18n.gd")

## La carpeta del addon (res://addons/scope_compass/), sacada de este script por si alguien la renombra.
var _dir: String = get_script().resource_path.get_base_dir() + "/"


func _get_name() -> String:
	return "ScopeCompassExportFilter"


func _export_begin(_features: PackedStringArray, _is_debug: bool, _path: String, _flags: int) -> void:
	var filter := _dir.trim_prefix("res://") + "*"
	var preset := get_export_preset()
	if preset and not preset.get_exclude_filter().contains(filter):
		push_warning(I18n.t("Scope Compass: los scripts del addon van a entrar al export como código muerto. Para dejarlos afuera, agregá %s en Recursos › Filtros para excluir del preset \"%s\".") % [filter, preset.get_preset_name()])


func _export_file(path: String, _type: String, _features: PackedStringArray) -> void:
	if path.begins_with(_dir):
		skip()
